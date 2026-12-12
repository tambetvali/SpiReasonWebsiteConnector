// OAuth providers for the webpage, the login choice list of the edit surface.
// A provider without configured secrets is listed but disabled: the site stays whole
// while keys are added with `wrangler secret put`.

export const PROVIDERS = {
  google: { label: "Google", authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", scope: "openid email profile", id: "GOOGLE" },
  github: { label: "GitHub", authorize: "https://github.com/login/oauth/authorize", token: "https://github.com/login/oauth/access_token", scope: "read:user user:email", id: "GITHUB" },
  microsoft: { label: "Microsoft", authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token", scope: "openid email profile", id: "MICROSOFT" },
  facebook: { label: "Facebook", authorize: "https://www.facebook.com/v19.0/dialog/oauth", token: "https://graph.facebook.com/v19.0/oauth/access_token", scope: "email public_profile", id: "FACEBOOK" },
  instagram: { label: "Instagram", authorize: "https://api.instagram.com/oauth/authorize", token: "https://api.instagram.com/oauth/access_token", scope: "user_profile", id: "INSTAGRAM" },
  twitter: { label: "X / Twitter", authorize: "https://twitter.com/i/oauth2/authorize", token: "https://api.twitter.com/2/oauth2/token", scope: "users.read tweet.read", id: "TWITTER", pkce: true },
};

export function providerList(env) {
  return Object.entries(PROVIDERS).map(([key, p]) => ({
    key,
    label: p.label,
    enabled: Boolean(env[`${p.id}_CLIENT_ID`] && env[`${p.id}_CLIENT_SECRET`]),
  }));
}

function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function startAuth(request, env, key) {
  const p = PROVIDERS[key];
  if (!p) return new Response("unknown provider", { status: 404 });
  const clientId = env[`${p.id}_CLIENT_ID`];
  if (!clientId) return new Response(`provider ${p.label} is not configured yet`, { status: 501 });
  const url = new URL(request.url);
  const state = crypto.randomUUID();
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
  const [, cState, verifier] = match ? decodeURIComponent(match[1]).split(":") : [];
  if (!code || !state || state !== cState) return new Response("state mismatch", { status: 400 });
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
  if (!res.ok) return new Response(`token exchange failed (${res.status})`, { status: 502 });
  const token = await res.json();
  // The identity itself is resolved by the provider's userinfo call in production;
  // here the session id is derived from the provider key + token prefix.
  const id = `${key}-${b64url(new TextEncoder().encode(String(token.access_token || token.id_token || "").slice(0, 24)))}`;
  const session = btoa(JSON.stringify({ id, provider: key, at: Date.now() })).replace(/=+$/, "");
  return new Response(null, {
    status: 302,
    headers: {
      location: "/?signed_in=" + encodeURIComponent(key),
      "set-cookie": `laegos_session=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
    },
  });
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
