// Sign-in by e-mail: a password box, and a letter that signs you in by itself.
//
// The site needs exactly one thing from the outside world — something that carries a letter — and
// Cloudflare's own Email Service does it with no other account: the binding `EMAIL`, a domain on this
// account, and `MAIL_FROM` on that domain. A provider (brevo, resend, mailersend) is a fallback for the
// day the letter has to reach strangers on a free plan; nothing here requires one.
//
// The flow, in full:
//   POST /api/signin  { email, password? }
//       password given  -> the password is checked, the session starts. Wrong or missing -> see below.
//       no password     -> a one-time link is mailed. The same answer every time: no one learns
//                          whether an address is registered.
//   GET  /auth/link?t=… -> the link signs the visitor in at once and sends them to /password
//   POST /api/password { password, password2 } -> set or change the password; a session is needed.
//   POST /api/signin  { email }            -> one letter, the same one, whoever the address belongs to.
import { sessionCookie } from "./auth.js";

const LINK_TTL = 30 * 60 * 1000;   // a link lives half an hour
const RESEND_AFTER = 30 * 1000;    // one letter a half-minute is plenty
const SESSION_SECONDS = 30 * 24 * 3600;

// A link lives in the Registry, not in a Worker's memory: the deployment restarts and moves between
// machines, and a link that a letter promised must still work when the letter is opened. The token
// is random and the row holds only the address and the moment, so a stored link is not a password.
async function saveLink(env, token, email, at) {
  await registryFetch(env, "/link/save", { token, email, at });
}
async function takeLink(env, token) {
  const res = await registryFetch(env, "/link/take", { token });
  const row = await res.json().catch(() => null);
  return row && row.email ? row : null;
}
const lastSent = new Map();        // e-mail -> timestamp, only to spare the mail service a repeat
// Passwords live in the Registry (a Durable Object, SQLite), never here: this map is the memory of a
// cold start, and a password must survive one.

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
  for (let i = 0; i < bits.length; i++) diff ^= bits[i] ^ want[i];
  return diff === 0;
}

async function pbkdf2(password, salt, rounds = 100000) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256);
  return new Uint8Array(bits);
}

const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// The session is the same for every way in: a link, a password, or a provider.
function makeSession(email, name = "") {
  return btoa(JSON.stringify({ id: email, provider: "email", email, name, at: Date.now() })).replace(/=+$/, "");
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

function normalise(email) {
  const e = String(email || "").trim().toLowerCase();
  // Deliberately simple: something@something.tld. The letter is the real proof.
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : "";
}

function token() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_");
}

// ---- sending a letter ---------------------------------------------------------------------------

function parseFrom(value) {
  const m = String(value).match(/^\s*"?([^"<]*)"?\s*<([^>]+)>/);
  return m ? { name: m[1].trim() || "LaeGOS Connector", email: m[2].trim() } : { name: "LaeGOS Connector", email: String(value).trim() };
}

// Cloudflare's own Email Service: a binding, no account anywhere else.
async function sendWithBinding(env, email, subject, html, text) {
  const from = env.MAIL_FROM || "";
  if (!from) return { sent: false, error: "no sender set" };
  try {
    await env.EMAIL.send({ to: email, from, subject, html, text });
    return { sent: true };
  } catch (err) {
    const why = String((err && err.message) || err);
    if (/verif|not allowed|unauthori|destination/i.test(why)) {
      return { sent: false, error: "that address is not verified in the account" };
    }
    return { sent: false, error: why.slice(0, 120) };
  }
}

// One function, three services: the fallback when no binding is available.
async function sendWithProvider(env, email, subject, html, text) {
  // Resend's own test sender works with no domain: it only writes to the address the account was
  // registered with, which is exactly what a letter to your own inbox needs.
  const from = env.MAIL_FROM || "LaeGOS Connector <onboarding@resend.dev>";
  // A key with no provider named is Resend: the one service this project is set up with.
  const key = env.MAIL_API_KEY || env.RESEND_API_KEY;
  const provider = (env.MAIL_PROVIDER || (env.RESEND_API_KEY ? "resend" : "")).toLowerCase();
  if (!provider || !key) return { sent: false, error: "no provider set" };
  const requests = {
    brevo: () => fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", headers: { "content-type": "application/json", "api-key": key },
      body: JSON.stringify({ sender: parseFrom(from), to: [{ email }], subject, htmlContent: html, textContent: text }),
    }),
    resend: () => fetch("https://api.resend.com/emails", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      // No click tracking and no open pixel: a tracking domain rewrites the sign-in link into
      // something like us-east-1.resend-clicks.com/CL0/http:%2F%2F…, which mangles the address and
      // can swallow the redirect. The link must stay exactly the link we wrote.
      body: JSON.stringify({ from, to: [email], subject, html, text,
        click_tracking: false, open_tracking: false }),
    }),
    mailersend: () => fetch("https://api.mailersend.com/v1/email", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ from: parseFrom(from), to: [{ email }], subject, html, text }),
    }),
  }[provider];
  if (!requests) return { sent: false, error: `unknown MAIL_PROVIDER "${provider}"` };
  try {
    const res = await requests();
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      let why = body.slice(0, 200);
      try { const j = JSON.parse(body); why = j.message || j.error || why; } catch { /* plain text */ }
      return { sent: false, error: `${provider} said: ${String(why).slice(0, 160)}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, error: `mail service unreachable: ${err && err.message}` };
  }
}

// Cloudflare's REST API with an API token: the way to reach Email Service with no extra account and no
// dashboard step, once a token with *Email Sending: Edit* is set as CLOUDFLARE_API_TOKEN. A token needs
// no domain of its own; whether a letter leaves depends on the account's sending setup, and the answer
// says which of the two stopped it.
async function sendWithToken(env, email, subject, html, text) {
  const token = env.CLOUDFLARE_API_TOKEN;
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  const from = env.MAIL_FROM || "";
  if (!token || !account) return { sent: false, error: "no token" };
  if (!from) return { sent: false, error: "MAIL_FROM is empty" };
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/email/sending/send`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ to: email, from, subject, html, text }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) return { sent: true };
    const why = (data.errors && data.errors[0] && (data.errors[0].message || data.errors[0].code)) || res.status;
    return { sent: false, error: `Cloudflare said: ${String(why).slice(0, 140)}` };
  } catch (err) {
    return { sent: false, error: `Cloudflare unreachable: ${err && err.message}` };
  }
}

// The order: the binding (nothing to set), then the API token (nothing but a token), then a provider.
// With none of them the link is shown on the page, so the site stays usable. Nothing here pretends a
// letter went out.
async function sendLetter(env, email, subject, html, text) {
  if (env.EMAIL) {
    const viaBinding = await sendWithBinding(env, email, subject, html, text);
    if (viaBinding.sent) return viaBinding;
    const viaToken = await sendWithToken(env, email, subject, html, text);
    if (viaToken.sent) return viaToken;
    if (env.MAIL_PROVIDER && env.MAIL_API_KEY) {
      const viaProvider = await sendWithProvider(env, email, subject, html, text);
      if (viaProvider.sent) return viaProvider;
      return { ...viaProvider, error: `${viaBinding.error}; ${viaProvider.error}` };
    }
    return { sent: false, error: `${viaBinding.error}${viaToken.error && viaToken.error !== "no token" ? "; " + viaToken.error : ""}` };
  }
  const viaToken = await sendWithToken(env, email, subject, html, text);
  if (viaToken.sent) return viaToken;
  const viaProvider = await sendWithProvider(env, email, subject, html, text);
  if (viaProvider.sent) return viaProvider;
  const why = [viaToken.error !== "no token" ? viaToken.error : "", viaProvider.error !== "no provider set" ? viaProvider.error : ""]
    .filter(Boolean).join("; ");
  return { sent: false, error: why };
}

function linkLetter(url) {
  // The same letter for everybody. Whether the address is new is not something the letter says.
  const text = `Open this link to sign in:\n\n${url}\n\n` +
    `It works once, for half an hour, and it also lets you set a password. ` +
    `If you did not ask for it, ignore this letter.`;
  const html = `<div style="font:16px/1.6 Georgia,serif;color:#101a2e">
  <p style="margin:0 0 .8rem">Open this link to sign in:</p>
  <p style="margin:0 0 .8rem"><a href="${url}" style="color:#1b4fa0">Sign in to LaeGOS Connector</a></p>
  <p style="margin:0;color:#5a5240">It works once, for half an hour, and it also lets you set a password.
  If you did not ask for it, ignore this letter.</p></div>`;
  return { text, html };
}

function originOf(request, env) {
  // PUBLIC_ORIGIN wins: a letter must never carry the address of whatever machine wrote it. A
  // loopback or private address is refused outright, because a link to 127.0.0.1 opens nothing
  // for the person who receives it.
  const fixed = String(env.PUBLIC_ORIGIN || "").replace(/\/+$/, "");
  if (fixed && !isPrivate(fixed)) return fixed;
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  const origin = `${proto}://${host}`;
  if (isPrivate(origin)) {
    console.error(`[mail] no PUBLIC_ORIGIN set and the request came from ${origin}: a letter would carry a link nobody else can open`);
  }
  return origin;
}

// 127.0.0.1, localhost, 0.0.0.0, ::1, 192.168.x, 10.x, 172.16–31.x — an address that means "this
// computer", never "the site".
function isPrivate(origin) {
  let host = "";
  try { host = new URL(origin).hostname.replace(/^\[|\]$/g, ""); } catch { return true; }
  if (!host) return true;
  if (host === "localhost" || host === "::1" || host === "0.0.0.0") return true;
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/\.local$/.test(host)) return true;
  return false;
}

// ---- signing in ---------------------------------------------------------------------------------

// POST /api/signin { email, password? } — a right password signs in; everything else gets a letter.
export async function signIn(request, env, body) {
  const email = normalise(body.email);
  const password = String(body.password || "");
  if (!email) return json({ error: "That does not look like an e-mail address." }, 400);

  // A password signs in only when it is right. Anything else — a wrong password, no password yet,
  // no such user — gets the same letter and the same words, so nothing tells who is registered.
  if (password) {
    const res = await registryFetch(env, "/password/get", { id: email });
    const row = await res.json().catch(() => ({}));
    const ok = row && row.hash ? await checkPassword(password, row.hash) : false;
    if (ok) return signedIn(email, body.back);
  }
  return mailLink(request, env, email, body.back);
}

function signedIn(email, back, extra = {}) {
  return new Response(JSON.stringify({ ok: true, id: email, back: safeBack(back), ...extra }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "set-cookie": sessionCookie(makeSession(email)),
    },
  });
}

async function mailLink(request, env, email, back) {
  const now = Date.now();
  // Asked twice in a minute: the same answer as the first time. No "already sent" hint, no
  // second letter, and nothing that says whether this address is known.
  if (now - (lastSent.get(email) || 0) < RESEND_AFTER) return json({ ok: true, sent: true, told: "check" });
  const t = token();
  lastSent.set(email, now);

  // One letter, the same letter, whoever the address belongs to. No branch for "new" and none for
  // "forgot", because that branch would be a way to ask the site who has an account.
  const origin = originOf(request, env);
  if (env.LOCAL_HOST && isPrivate(origin)) {
    // A stand-in with no public address and no mail service: it cannot sign anyone in, and it does
    // not print a link to itself that would open nothing for the person who asked.
    lastSent.delete(email);
    return json({ ok: false, sent: false,
      error: "This copy has no mail service and no public address, so it cannot send a sign-in letter. Use the deployed site." }, 503);
  }
  await saveLink(env, t, email, now);
  const url = `${origin}/auth/link?t=${encodeURIComponent(t)}` +
    (back ? `&back=${encodeURIComponent(safeBack(back))}` : "");
  const { text, html } = linkLetter(url);
  const result = await sendLetter(env, email, "Sign in to LaeGOS Connector", html, text);

  if (!result.sent) {
    // The letter did not leave. The person is told exactly that, in words, and given nothing else:
    // no link on the page, no console secret, no alternative way in.
    console.error(`[mail] letter to ${email} did not leave: ${result.error}`);
    // The mail service's own words, so a wrong key or an unverified domain can be seen and fixed.
    // They say nothing about the account: this answer is the same for every address.
    return json({ ok: false, sent: false,
      error: "The sign-in letter could not be sent just now. Nothing was created. Try again in a moment.",
      mail: String(result.error || "").slice(0, 200) }, 502);
  }
  return json({ ok: true, sent: true, told: "check" });
}

// GET /auth/link?t=… — the link in the letter: one use, half an hour, and straight in.
export async function linkLogin(request, env) {
  const url = new URL(request.url);
  const t = url.searchParams.get("t") || "";
  const back = safeBack(url.searchParams.get("back"));
  // Taken, not read: one use, whether or not the page that follows is reached.
  const entry = t ? await takeLink(env, t) : null;
  if (!entry || Date.now() - Number(entry.at) > LINK_TTL) {
    return redirect(originOf(request, env) + "/password?expired=1&back=" + encodeURIComponent(back), env, request);
  }
  const email = String(entry.email).toLowerCase();
  // The account exists now, and the name a person chose survives the next sign-in.
  await registryFetch(env, "/upsert", { id: email, email, display: "", provider: "email", providerId: email });
  const cookie = sessionCookie(makeSession(email));
  const res = redirect(`${originOf(request, env)}/password?set=1&back=${encodeURIComponent(back)}`, env, request);
  res.headers.append("set-cookie", cookie);
  return res;
}

function redirect(location, env, request) {
  // no-store: a link that was already used must not be replayed out of a cache.
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
}

function safeBack(raw) {
  const path = String(raw || "/chat");
  if (!path.startsWith("/") || path.startsWith("//")) return "/chat";
  return path;
}

// ---- the password ---------------------------------------------------------------------------------

// POST /api/password { password, password2 } — needs the session the letter created.
export async function setPassword(request, env, body, session) {
  // The session already proved the address when the letter was opened, so it is taken as it is.
  const email = String((session && session.id) || "").trim().toLowerCase();
  if (!email) return json({ error: "Open the link from the letter first." }, 403);
  const password = String(body.password || "");
  const again = String(body.password2 || "");
  if (password.length < 8) return json({ error: "Use at least 8 characters." }, 400);
  if (again && password !== again) return json({ error: "The two passwords are not the same." }, 400);
  const hash = await hashPassword(password);
  const res = await registryFetch(env, "/password", { id: email, hash });
  if (!res.ok) return json({ error: "The password could not be saved." }, 502);
  return json({ ok: true });
}

// Kept for the old routes: a code is no longer how anyone signs in, but a proved address still may set
// a password once it is signed in, which `setPassword` already checks through the session.
export function markProved() {}

// The route name goes on the object, not in its address: both hosts answer a name, and neither has to
// parse a URL to find it.
// The user record, or an empty object: an unknown address answers null, which is not a fact to crash on.
async function userRecord(env, id) {
  const res = await registryFetch(env, "/user", { id });
  const data = await res.json().catch(() => null);
  return data && typeof data === "object" ? data : {};
}

async function registryFetch(env, path, body) {
  if (!env.REGISTRY) return new Response(JSON.stringify({ error: "no registry bound" }), { status: 503 });
  const id = env.REGISTRY.idFromName("registry");
  const stub = env.REGISTRY.get(id);
  // A Durable Object's stub takes a real Request; the local host's stub takes a small object with
  // `json()`. Building the Request here satisfies both, and neither host is left to guess.
  return stub.fetch(new Request("https://registry" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}),
  }));
}

export { SESSION_SECONDS };
