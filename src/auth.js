// OAuth providers for the webpage, the login choice list of the edit surface.
// A provider without configured secrets is listed but disabled: the site stays whole
// while keys are added with `wrangler secret put`.

// Two ways in, each behind one switch, and nothing else:
//
//   EMAIL_LOGIN = "on" | "off"   (default "on")   the e-mail letter: address, letter, link
//   CONNECTORS  = "github,google" | "all" | "off" (default "off")   provider buttons, one per
//                                                  provider that has its keys
//
// A provider's switch alone is not enough: it also needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET
// (and so on). The switch says "may be offered"; the keys say "can be offered"; both must be true
// for a button to appear. That is the whole rule, and it is the same one /api/config reports.
const ON = (v, fallback) => {
  const s = String(v == null ? "" : v).trim().toLowerCase();
  if (!s) return fallback;
  return s !== "off" && s !== "false" && s !== "no" && s !== "0" && s !== "none";
};

export const emailLoginOn = (env) => ON(env.EMAIL_LOGIN, true);
export const CONNECTORS_ENABLED = (env) =>
  String(env.CONNECTORS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
export const connectorOn = (env, key) => {
  const list = CONNECTORS_ENABLED(env);
  if (list.includes("off") || list.includes("none")) return false;
  return list.includes(key) || list.includes("all");
};

// One place that says what the login system currently is, so the page, the manual and a developer
// read the same answer: which ways in are on, and for each provider, why it is or is not there.
export function configReport(env) {
  const email = emailLoginOn(env);
  const providers = providerList(env);
  return {
    email: { on: email, route: "/api/signin", link: "/auth/link" },
    connectors: {
      switch: String(env.CONNECTORS || "off"),
      on: providers.some((p) => p.enabled),
      providers,
    },
    // Any way in at all. If this is false the site is read-only: no one can sign in, and the page says so.
    anyoneCanSignIn: email || providers.some((p) => p.enabled),
  };
}

export const PROVIDERS = {
  google: { label: "Google", authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", scope: "openid email profile", id: "GOOGLE" },
  github: { label: "GitHub", authorize: "https://github.com/login/oauth/authorize", token: "https://github.com/login/oauth/access_token", scope: "read:user user:email", id: "GITHUB" },
  microsoft: { label: "Microsoft", authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token", scope: "openid email profile", id: "MICROSOFT" },
  facebook: { label: "Facebook", authorize: "https://www.facebook.com/v19.0/dialog/oauth", token: "https://graph.facebook.com/v19.0/oauth/access_token", scope: "email public_profile", id: "FACEBOOK" },
  instagram: { label: "Instagram", authorize: "https://api.instagram.com/oauth/authorize", token: "https://api.instagram.com/oauth/access_token", scope: "user_profile", id: "INSTAGRAM" },
  // X calls them "Consumer Key" and "Consumer Key Secret"; to OAuth 2.0 they are the client id and
// client secret. The Bearer Token on that page is not used here: sign-in carries the user's own token.
  twitter: { label: "X / Twitter", authorize: "https://x.com/i/oauth2/authorize", token: "https://api.twitter.com/2/oauth2/token", scope: "users.read tweet.read offline.access", id: "X", pkce: true },
};

// A provider is ready when it has both halves. A public client (no secret, PKCE only) is
// ready with its id alone, so X and Instagram still work without a secret.
export function providerList(env) {
  return Object.entries(PROVIDERS).map(([key, p]) => {
    if (!connectorOn(env, key)) {
      // Not offered, not greyed: absent. The reason is documented in LOGIN.md.
      return { key, label: p.label, enabled: false, hasId: Boolean(env[`${p.id}_CLIENT_ID`]),
        hasSecret: Boolean(env[`${p.id}_CLIENT_SECRET`]), disabled: "switched off (CONNECTORS)" };
    }
    const id = env[`${p.id}_CLIENT_ID`] || env[`${key.toUpperCase()}_CLIENT_ID`];
    const secret = env[`${p.id}_CLIENT_SECRET`] || env[`${key.toUpperCase()}_CLIENT_SECRET`];
    // A secret on its own is half a key: the button cannot start a sign-in without the id, so the
    // list says plainly which half is there.
    const ready = Boolean(id) && (Boolean(secret) || Boolean(p.publicClient) || Boolean(p.pkce));
    const missing = ready ? [] : [
      ...(id ? [] : [`${p.id}_CLIENT_ID`]),
      ...(secret || p.publicClient ? [] : [`${p.id}_CLIENT_SECRET`]),
    ];
    return { key, label: p.label, enabled: ready, hasId: Boolean(id), hasSecret: Boolean(secret), missing };
  });
}

function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function startAuth(request, env, key) {
  const p = PROVIDERS[key];
  if (!p) return new Response("unknown provider", { status: 404 });
  if (!connectorOn(env, key)) {
    return new Response(failPage(key, `${p.label} sign-in is switched off`,
      `This site signs in by e-mail code. Provider connectors are disabled; see LOGIN.md.
      <p><a style="color:#e8c76a" href="/chat">sign in with a code</a></p>`),
      { status: 403, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  const clientId = env[`${p.id}_CLIENT_ID`] || env[`${key.toUpperCase()}_CLIENT_ID`];
  if (!clientId) {
    // Not a dead end: say exactly which secret is missing and where to put it.
    const need = `${p.id}_CLIENT_ID` + (p.publicClient ? "" : ` and ${p.id}_CLIENT_SECRET`);
    const body = `<!doctype html><meta charset="utf-8"><title>${p.label}: not configured</title>
<body style="font:15px/1.6 ui-serif,Georgia,serif;background:#101a2e;color:#f2e6c8;padding:2rem">
<h1 style="font-size:1.2rem">${p.label} sign-in is not configured</h1>
<p>Add <code>${need}</code> as Worker secrets, then try again:</p>
<pre style="background:#16233c;padding:1rem;border-radius:8px">wrangler secret put ${p.id}_CLIENT_ID
wrangler secret put ${p.id}_CLIENT_SECRET</pre>
<p>Redirect URI at the provider: <code>${new URL(request.url).origin}/auth/${key}/callback</code></p>
<p><a style="color:#e8c76a" href="/chat">&larr; back to the chat</a></p>`;
    return new Response(body, { status: 501, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  const url = new URL(request.url);
  // Where the sign-in started: the chat page, its room, or the site. Only same-origin paths are
  // honoured, so this can never become an open redirect.
  const back = safeBack(url.searchParams.get("back"), key);
  const state = `${crypto.randomUUID()}|${back}`;
  const verifier = p.pkce ? b64url(crypto.getRandomValues(new Uint8Array(32))) : null;
  const challenge = p.pkce
    ? b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))
    : null;
  const redirect = `${url.origin}/auth/${key}/callback`;
  const authorize = new URL(p.authorize);
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", redirect);
  authorize.searchParams.set("scope", p.scope);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("response_type", "code");
  if (challenge) {
    authorize.searchParams.set("code_challenge", challenge);
    authorize.searchParams.set("code_challenge_method", "S256");
  }
  const cookie = `laegos_state=${key}:${state}:${verifier || ""}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
  return new Response(null, { status: 302, headers: { location: authorize.toString(), "set-cookie": cookie } });
}

export async function finishAuth(request, env, key) {
  const p = PROVIDERS[key];
  if (!p) return new Response("unknown provider", { status: 404 });
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/laegos_state=([^;]+)/);
  const parts = match ? decodeURIComponent(match[1]).split(":") : [];
  // key : state(uuid|back) : verifier — the state may hold a colon of its own.
  const cState = parts.length > 3 ? parts.slice(1, -1).join(":") : parts[1];
  const verifier = parts.length > 2 ? parts[parts.length - 1] : "";
  if (url.searchParams.get("error")) {
    // The provider itself refused (consent declined, app not enabled for sign-in).
    return new Response(failPage(key, "the provider refused the sign-in",
      `${url.searchParams.get("error")}: ${url.searchParams.get("error_description") || ""}`),
      { status: 400, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (!code || !state || state !== cState) {
    return new Response(failPage(key, "this sign-in could not be completed",
      `no code came back, or the browser lost the cookie that started the sign-in (a private window,
      a different domain, or more than ten minutes between the two steps).
      <p>The provider sent: ${code ? "a code" : "no code"}; state ${state ? "present" : "missing"}.</p>`),
      { status: 400, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  const form = new URLSearchParams({
    client_id: env[`${p.id}_CLIENT_ID`],
    client_secret: env[`${p.id}_CLIENT_SECRET`],
    code,
    grant_type: "authorization_code",
    redirect_uri: `${url.origin}/auth/${key}/callback`,
  });
  if (verifier) form.set("code_verifier", verifier);
  const res = await fetch(p.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form,
  });
  if (!res.ok) {
    // Say what the provider said, in the page: a callback mismatch and a bad secret look the same
    // from here, and the answer names which.
    const detail = await res.text().catch(() => "");
    return new Response(failPage(key, `the provider refused the token exchange (${res.status})`,
      `${detail.slice(0, 400) || "no detail given"}

      <p>If this says the redirect_uri does not match, the callback URL on the provider's app page
      must be exactly <code>${new URL(request.url).origin}/auth/${key}/callback</code>.</p>`),
      { status: 502, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  const token = await res.json();
  // Who this is: the provider's own userinfo answer. The e-mail, when there is one, is the
  // identity — two providers with the same address are the same person, with the same bits.
  const who = await identify(key, token).catch(() => ({}));
  const id = who.email || `${key}-${b64url(new TextEncoder().encode(String(token.access_token || token.id_token || "").slice(0, 24)))}`;
  const session = btoa(JSON.stringify({ id, provider: key, email: who.email || "", name: who.name || "", at: Date.now() })).replace(/=+$/, "");
  // The cookie is set on the response that lands back on our own origin, and it lasts a month:
  // a session made in the chat is the session the site reads, and the other way round.
  const sessionCookie = `laegos=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;
  return new Response(null, {
    status: 302,
    headers: {
      location: returnTo(request, key),
      // Two names for one session: the page and the chat each read their own.
      "set-cookie": cookie,
      "set-cookie": `laegos_session=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
      "content-type": "text/html; charset=utf-8",
    },
    // A page, not an empty redirect: it tells the window that opened it, then shows the way back.
    body: `<!doctype html><meta charset="utf-8"><title>Signed in — LaeGOS Connector</title>
<body style="font:15px/1.6 ui-serif,Georgia,serif;background:#101a2e;color:#f2e6c8;padding:2rem;margin:0">
<p>Signed in as <b>${(who.name || who.email || "you").replace(/[<>&]/g, "")}</b>.</p>
<p><a style="color:#e8c76a" href="${returnTo(request, key)}">Back to the chat</a> — this window can be closed.</p>
<script>
  try { if (window.opener) { window.opener.postMessage({ type: "laegos:signed-in" }, location.origin); } } catch (e) {}
  try { if (window.opener) { window.opener.focus(); } } catch (e) {}
</script></body>`,
  });
}

// The userinfo call, per provider: an e-mail and a display name where the provider gives them.
async function identify(key, token) {
  const bearer = { headers: { authorization: `Bearer ${token.access_token}`, accept: "application/json" } };
  if (key === "github") {
    const user = await (await fetch("https://api.github.com/user", { ...bearer, headers: { ...bearer.headers, "user-agent": "laegos-connector" } })).json();
    let email = user.email;
    if (!email) {
      const list = await (await fetch("https://api.github.com/user/emails", { ...bearer, headers: { ...bearer.headers, "user-agent": "laegos-connector" } })).json();
      email = Array.isArray(list) ? (list.find((e) => e.primary && e.verified) || list.find((e) => e.verified) || {}).email : "";
    }
    return { email: (email || "").toLowerCase(), name: user.name || user.login || "" };
  }
  if (token.id_token) {
    const claims = JSON.parse(atob(String(token.id_token).split(".")[1] || "e30="));
    return { email: String(claims.email || "").toLowerCase(), name: claims.name || claims.preferred_username || "" };
  }
  const map = {
    google: "https://openidconnect.googleapis.com/v1/userinfo",
    microsoft: "https://graph.microsoft.com/oidc/userinfo",
    facebook: "https://graph.facebook.com/me?fields=id,name,email",
    instagram: "https://graph.instagram.com/me?fields=id,username",
    x: "https://api.twitter.com/2/users/me?user.fields=name,username",
    twitter: "https://api.twitter.com/2/users/me?user.fields=name,username",
  };
  if (!map[key]) return {};
  const who = await (await fetch(map[key], bearer)).json();
  return {
    email: String(who.email || "").toLowerCase(),
    name: who.name || who.username || (who.data && who.data.name) || "",
  };
}

// One page for every failure on the way back, so a dead end is readable instead of a blank screen.
function failPage(key, title, detail) {
  return `<!doctype html><meta charset="utf-8"><title>${key}: sign-in failed</title>
<body style="font:15px/1.6 ui-serif,Georgia,serif;background:#101a2e;color:#f2e6c8;padding:2rem;margin:0">
<h1 style="font-size:1.15rem;margin:0 0 .6rem">${title}</h1>
<pre style="white-space:pre-wrap;background:#16233c;padding:1rem;border-radius:8px;font-size:13px">${detail}</pre>
<p><a style="color:#e8c76a" href="/chat">try again in the chat</a></p></body>`;
}

// A path on this site, and nothing else. A chat page keeps its room and its windows.
function safeBack(raw, key) {
  if (!raw) return key === "github" ? "/" : "/";
  let path = String(raw);
  try { if (/^https?:/i.test(path)) path = new URL(path).pathname + new URL(path).search; } catch { return "/"; }
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/auth/")) return "/";
  return path;
}

// After the provider sends the code back, land where the sign-in began.
function returnTo(request, key) {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(/laegos_state=([^;]+)/);
  let back = "/";
  if (m) {
    const parts = decodeURIComponent(m[1]).split(":");
    // key : state(uuid|back) : verifier — the state may itself hold a colon, so rebuild it.
    const state = parts.length > 3 ? parts.slice(1, -1).join(":") : parts[1];
    back = safeBack(state.split("|")[1], key);
  }
  const join = back.includes("?") ? "&" : "?";
  return `${back}${join}signed_in=${encodeURIComponent(key)}`;
}

export function sessionCookie(session) {
  return `laegos_session=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`;
}

export function sessionOf(request) {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(/laegos_session=([^;]+)/);
  if (!m) return null;
  try {
    const raw = m[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(raw));
  } catch { return null; }
}
