// Sign-in by e-mail: a code, no password, no provider.
//
// This is the login the site actually uses. It needs one thing — a way to send a letter — and every
// mail service below speaks plain HTTPS, so it runs on Cloudflare's free tier without a paid account.
//
//   MAIL_PROVIDER   brevo | resend | mailersend | smtp-less console
//   MAIL_API_KEY    the service's API key
//   MAIL_FROM       the verified sender address, e.g. "LaeGOS Connector <bot@yourdomain>"
//
// With none of these set the site still works: the code is printed to the Worker's log and shown on
// the page in a banner marked "development". That keeps a local test honest without a mail account.
import { sessionCookie } from "./auth.js";

const CODE_TTL = 15 * 60 * 1000;   // a code lives fifteen minutes
const MAX_TRIES = 6;               // wrong guesses per code
const RESEND_AFTER = 45 * 1000;    // one letter a minute is plenty

const codes = new Map();           // e-mail -> { code, at, tries }
const lastSent = new Map();        // e-mail -> timestamp

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

function normalise(email) {
  const e = String(email || "").trim().toLowerCase();
  // Deliberately simple: something@something.tld. The letter is the real proof.
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : "";
}

function sixDigits() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, "0");
}

// One function, three services, and a console fallback.
export async function sendCode(env, email, code) {
  const from = env.MAIL_FROM || "LaeGOS Connector <no-reply@localhost>";
  const subject = `${code} is your LaeGOS Connector code`;
  const text = `Your sign-in code is ${code}.\n\nIt works once, for fifteen minutes. If you did not ask for it, ignore this letter.`;
  const provider = (env.MAIL_PROVIDER || "").toLowerCase();
  const key = env.MAIL_API_KEY;

  if (!provider || !key) {
    console.log(`[mail] no provider set — code for ${email}: ${code}`);
    return { sent: false, dev: true, code };
  }

  const requests = {
    brevo: () => fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "content-type": "application/json", "api-key": key },
      body: JSON.stringify({
        sender: parseFrom(from), to: [{ email }], subject,
        htmlContent: letterHtml(code), textContent: text,
      }),
    }),
    resend: () => fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ from, to: [email], subject, html: letterHtml(code), text }),
    }),
    mailersend: () => fetch("https://api.mailersend.com/v1/email", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        from: parseFrom(from), to: [{ email }], subject,
        html: letterHtml(code), text,
      }),
    }),
  };
  const send = requests[provider];
  if (!send) return { sent: false, error: `unknown MAIL_PROVIDER "${provider}"` };
  try {
    const res = await send();
    if (!res.ok) return { sent: false, error: `mail service said ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { sent: true };
  } catch (err) {
    return { sent: false, error: `mail service unreachable: ${err && err.message}` };
  }
}

function parseFrom(value) {
  const m = String(value).match(/^\s*"?([^"<]*)"?\s*<([^>]+)>/);
  return m ? { name: m[1].trim() || "LaeGOS Connector", email: m[2].trim() } : { name: "LaeGOS Connector", email: String(value).trim() };
}

function letterHtml(code) {
  return `<div style="font:16px/1.6 Georgia,serif;color:#101a2e">
  <p style="margin:0 0 .6rem">Your sign-in code:</p>
  <p style="font-size:30px;letter-spacing:.22em;font-weight:700;margin:0 0 .8rem">${code}</p>
  <p style="margin:0;color:#5a5240">It works once, for fifteen minutes. If you did not ask for it, ignore this letter.</p>
</div>`;
}

// POST /api/email/start { email }  -> sends a code (or shows it in development)
export async function startEmailLogin(request, env, body) {
  const email = normalise(body.email);
  if (!email) return json({ error: "That does not look like an e-mail address." }, 400);
  const now = Date.now();
  const previous = lastSent.get(email) || 0;
  if (now - previous < RESEND_AFTER) {
    return json({ error: "A code was just sent. Wait a minute before asking for another." }, 429);
  }
  const code = sixDigits();
  codes.set(email, { code, at: now, tries: 0 });
  lastSent.set(email, now);
  // Forget old entries so the map cannot grow without limit.
  for (const [k, v] of codes) if (now - v.at > CODE_TTL) codes.delete(k);
  const result = await sendCode(env, email, code);
  if (!result.sent && !result.dev) return json({ error: result.error || "The letter could not be sent." }, 502);
  return json({
    ok: true, email,
    sent: Boolean(result.sent),
    // In development the code is shown, so the site can be used with no mail account at all.
    devCode: result.dev ? result.code : undefined,
  });
}

// POST /api/email/verify { email, code } -> the session cookie, exactly as an OAuth sign-in gives it
export async function verifyEmailLogin(request, env, body) {
  const email = normalise(body.email);
  const code = String(body.code || "").trim();
  const entry = email ? codes.get(email) : null;
  if (!entry) return json({ error: "No code is waiting for that address. Ask for one." }, 400);
  if (Date.now() - entry.at > CODE_TTL) { codes.delete(email); return json({ error: "That code has expired. Ask for a new one." }, 400); }
  entry.tries += 1;
  if (entry.tries > MAX_TRIES) { codes.delete(email); return json({ error: "Too many tries. Ask for a new code." }, 429); }
  if (code !== entry.code) return json({ error: "That code is not right." }, 400);
  codes.delete(email);
  // The e-mail is the identity, exactly as it is with a provider: one address, one user.
  const session = btoa(JSON.stringify({ id: email, provider: "email", email, name: body.name || "", at: Date.now() })).replace(/=+$/, "");
  const back = safeBack(body.back);
  return new Response(JSON.stringify({ ok: true, id: email, back }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "set-cookie": sessionCookie(session),
    },
  });
}

function safeBack(raw) {
  const path = String(raw || "/");
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  return path;
}
