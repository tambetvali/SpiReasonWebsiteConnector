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
// Passwords live in the Registry (a Durable Object, SQLite), never here: this map is the memory of
// a cold start, and a password must survive one.

// PBKDF2, 100k rounds, a random salt: slow enough to make a stolen table useless, fast enough to
// stay inside a Worker's CPU budget.
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(password, salt);
  return `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;
}

export async function checkPassword(password, stored) {
  const [scheme, rounds, saltB64, hashB64] = String(stored || "").split("$");
  if (scheme !== "pbkdf2" || !saltB64 || !hashB64) return false;
  const bits = await pbkdf2(password, unb64(saltB64), Number(rounds) || 100000);
  const want = unb64(hashB64);
  // Constant-time compare: the length is not secret, the bytes are.
  if (bits.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ want[i];
  return diff === 0;
}

async function pbkdf2(password, salt, rounds = 100000) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256);
  return new Uint8Array(bits);
}

const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// The session is the same for every way in: a code, a password, or (later) a provider.
function makeSession(email, name = "") {
  return btoa(JSON.stringify({ id: email, provider: "email", email, name, at: Date.now() })).replace(/=+$/, "");
}

// How long a browser stays signed in when "remember me" is ticked.
const SESSION_SECONDS = 30 * 24 * 3600;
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

// Cloudflare's own Email Service: a binding, no account anywhere else. It is the one way this site
// can send a letter with nothing to buy and no key to paste — and on the free plan it can only write
// to addresses the account owner has verified, which is fine for the owner and not for strangers.
async function sendWithBinding(env, email, subject, html, text) {
  const from = env.MAIL_FROM || "";
  if (!from) return { sent: false, error: "MAIL_FROM is not set, so the Cloudflare binding has no sender" };
  try {
    await env.EMAIL.send({ to: email, from, subject, html, text });
    return { sent: true };
  } catch (err) {
    const why = String((err && err.message) || err);
    // The free plan's rule, said in words a visitor can act on.
    if (/verif|not allowed|unauthori|destination/i.test(why)) {
      return { sent: false, error: "on the free plan Cloudflare writes only to addresses verified in the account", binding: true };
    }
    return { sent: false, error: `Cloudflare Email said: ${why}`, binding: true };
  }
}

// The temporary-password letter: the same mechanics, different words.
async function sendPassword(env, email, password, known) {
  const from = env.MAIL_FROM || "LaeGOS Connector <no-reply@localhost>";
  const provider = (env.MAIL_PROVIDER || "").toLowerCase();
  const key = env.MAIL_API_KEY;
  const subject = known ? "Your temporary password" : "Welcome: your temporary password";
  // Cloudflare's binding first: it needs no provider and no key, only a domain on this account.
  if (env.EMAIL) {
    const htmlB = `<p>${known ? "Your temporary password" : "Welcome. Your temporary password"}:</p>` +
      `<p style="font-size:26px;letter-spacing:.18em;font-weight:700">${password}</p>` +
      `<p>Type it in the password box on the site. It works for fifteen minutes.</p>`;
    const textB = `${known ? "Your temporary password" : "Welcome. Your temporary password"} is ${password}. ` +
      "Type it in the password box on the site. It works for fifteen minutes.";
    const viaBinding = await sendWithBinding(env, email, subject, htmlB, textB);
    if (viaBinding.sent) return viaBinding;
    if (!env.MAIL_PROVIDER || !env.MAIL_API_KEY) return { ...viaBinding, dev: true, password, hint: viaBinding.error };
  }
  const text = `${known ? "Your temporary password" : "Welcome. Your temporary password"} is ${password}.\n\n` +
    `Type it in the password box on the site. It works for fifteen minutes; after signing in you can choose your own.`;
  if (!provider || !key) {
    console.log(`[mail] no provider set — temporary password for ${email}: ${password}`);
    return { sent: false, dev: true, password };
  }
  const html = `<div style="font:16px/1.6 Georgia,serif;color:#101a2e">
    <p style="margin:0 0 .6rem">${known ? "Your temporary password" : "Welcome. Your temporary password"}:</p>
    <p style="font-size:26px;letter-spacing:.18em;font-weight:700;margin:0 0 .8rem">${password}</p>
    <p style="margin:0;color:#5a5240">Type it in the password box on the site. It works for fifteen minutes;
    after signing in you can choose your own.</p></div>`;
  const send = {
    brevo: () => fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { "content-type": "application/json", "api-key": key },
      body: JSON.stringify({ sender: parseFrom(from), to: [{ email }], subject, htmlContent: html, textContent: text }),
    }),
    resend: () => fetch("https://api.resend.com/emails", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ from, to: [email], subject, html, text }),
    }),
    mailersend: () => fetch("https://api.mailersend.com/v1/email", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ from: parseFrom(from), to: [{ email }], subject, html, text }),
    }),
  }[provider];
  if (!send) return { sent: false, error: `unknown MAIL_PROVIDER "${provider}"` };
  try {
    const res = await send();
    if (!res.ok) return { sent: false, error: `mail service said ${res.status}` };
    return { sent: true };
  } catch (err) { return { sent: false, error: `mail service unreachable: ${err && err.message}` }; }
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
  markProved(email);
  // The e-mail is the identity, exactly as it is with a provider: one address, one user.
  const session = makeSession(email, body.name || "");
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

// The Registry Durable Object is where a user lives, so the password lives there too.
async function registryFetch(env, path, body) {
  if (!env.REGISTRY) return new Response(JSON.stringify({ error: "no registry bound" }), { status: 503 });
  const id = env.REGISTRY.idFromName("registry");
  return env.REGISTRY.get(id).fetch("https://registry" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ---- password: set one, then sign in with it --------------------------------------------------
// The first password is set only for an address that proved itself with a code (POST /api/email/verify
// returns `firstTime: true` for one). After that the password is the fast way in, and a code can still
// reset it.
export async function setPassword(request, env, body, session) {
  const email = normalise(body.email);
  if (!email) return json({ error: "An address is needed." }, 400);
  // Either the caller just proved the address with a code, or is already signed in as it.
  const proved = session?.id === email || codes.get(email + ":proved") !== undefined;
  if (!proved) return json({ error: "Verify the address with a code first." }, 403);
  const password = String(body.password || "");
  const again = String(body.password2 || password);
  if (password.length < 8) return json({ error: "Use at least 8 characters." }, 400);
  if (password !== again) return json({ error: "The two passwords are not the same." }, 400);
  const hash = await hashPassword(password);
  const res = await registryFetch(env, "/password", { id: email, hash });
  if (!res.ok) return json({ error: "The password could not be saved." }, 502);
  codes.delete(email + ":proved");
  return json({ ok: true });
}

// Sign in with an address and its password. A wrong address and a wrong password look the same.
export async function passwordLogin(request, env, body) {
  const email = normalise(body.email);
  const password = String(body.password || "");
  if (!email || !password) return json({ error: "An address and a password are needed." }, 400);
  const res = await registryFetch(env, "/password/get", { id: email });
  const row = await res.json().catch(() => ({}));
  const ok = row && row.hash ? await checkPassword(password, row.hash) : false;
  if (!ok) {
    // Do the work anyway for an unknown address, so timing does not say who has an account.
    if (!row || !row.hash) await hashPassword(password);
    return json({ error: "That address and password do not match." }, 401);
  }
  return new Response(JSON.stringify({ ok: true, id: email, back: safeBack(body.back) }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "set-cookie": sessionCookie(makeSession(email)),
    },
  });
}

// The simple way in: one address, one box. A temporary password is made and mailed; the visitor types
// it in the password box. No second step, no separate form.
export async function startPasswordLogin(request, env, body) {
  const email = normalise(body.email);
  if (!email) return json({ error: "That does not look like an e-mail address." }, 400);
  const now = Date.now();
  if (now - (lastSent.get("pw:" + email) || 0) < RESEND_AFTER) {
    return json({ error: "A password was just sent. Wait a minute before asking again." }, 429);
  }
  const temp = sixDigits();
  const hash = await hashPassword(temp);
  const saved = await registryFetch(env, "/password", { id: email, hash, temporary: true });
  if (!saved.ok) return json({ error: "The password could not be made." }, 502);
  lastSent.set("pw:" + email, now);
  const known = Boolean((await (await registryFetch(env, "/user", { id: email })).json()).created_at);
  const result = await sendPassword(env, email, temp, known);
  if (!result.sent && !result.dev) return json({ error: result.error || "The letter could not be sent." }, 502);
  return json({
    ok: true, email,
    sent: Boolean(result.sent),
    devPassword: result.dev ? result.password : undefined,
    hint: result.dev ? (result.hint || "") : "",   // why no letter went out, in plain words
    known,   // false: a new address, so the letter says "temporary password"
  });
}

// A code also resets a forgotten password: same start, then the code sets a new one.
export function markProved(email) {
  if (email) codes.set(email + ":proved", Date.now());
}
