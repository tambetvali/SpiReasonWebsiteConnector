# Environment variables — the dashboard manual

Everything is set on one page:

**<https://dash.cloudflare.com/8e95162c27692f134460856354edaeb2/workers/services/view/spireasonwebsiteconnector/production/settings>**

It has two sections. Use both:

- **Runtime Variables and Settings** — the plain variables (table below) and every secret. A secret is
  added the same way as a variable: *Add variable* → type the name → paste the value → **Encrypt** →
  *Save and deploy*.
- **Bindings** — nothing to add. `REGISTRY`, `CHAT`, `SPAM` (Durable Objects) and `ASSETS` (static
  files) come from `wrangler.toml` and are already there. Leave them alone.

After saving, open `/chat` and reload. Each chapter below is complete on its own: the variables, where
the value comes from, the redirect URI, the traps, and how to check it worked.

---

## What needs nothing

The site, the chat, the WebSockets, presence, the 6-bit status, crowns, link books and both MCP
plugins (`/ChatViewPlug`, `/ChatEditPlug`) work with no configuration at all. Only sign-in and the
enforced OpenAI moderation need values.

---

## Chapter 1 — Google

**Set these two:**

| Name | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | from Google, ends `.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | from Google, starts `GOCSPX-` |

**Where to get them:** <https://console.cloud.google.com/apis/credentials> → *Create credentials →
OAuth client ID → Web application*. If the project has no consent screen yet, fill **OAuth consent
screen** first (External, app name, your e-mail, Save) — without it the client cannot be created.
Copy *Client ID* and *Client secret* from the dialog.

**Redirect URI to add there** (*Authorized redirect URIs*):

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/google/callback
```

**Details:** scopes are `openid email profile`, which need no review. While the consent screen is in
*Testing*, only accounts listed as test users can sign in; *Publish app* opens it to everyone. The
address Google returns is the identity, so a person signing in with Google and later with GitHub on
the same address is one user with one set of bits.

**Check:** `/api/whoami` shows `"key":"google","enabled":true`.

---

## Chapter 2 — GitHub

**Set these two:**

| Name | Value |
| --- | --- |
| `GITHUB_CLIENT_ID` | from GitHub, 20 characters |
| `GITHUB_CLIENT_SECRET` | from GitHub, shown once |

**Where to get them:** <https://github.com/settings/developers> → *OAuth Apps → New OAuth App*.
Homepage URL: `https://spireasonwebsiteconnector.tambetvali.workers.dev`. Then *Register application*,
copy **Client ID**, press **Generate a new client secret** and copy it immediately — it is not shown
again.

**Authorization callback URL to set there:**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/github/callback
```

**Details:** scope is `read:user user:email`. If the person's address is private, the Worker asks
`/user/emails` for the verified primary one, so a private address still resolves. An OAuth App is
enough; a GitHub App is not needed.

**Check:** `/api/whoami` shows `"key":"github","enabled":true`.

---

## Chapter 3 — Microsoft

**Set these two:**

| Name | Value |
| --- | --- |
| `MICROSOFT_CLIENT_ID` | the *Application (client) ID* on the app's Overview page |
| `MICROSOFT_CLIENT_SECRET` | the secret's **Value**, not its Secret ID |

**Where to get them:** <https://entra.microsoft.com> → *App registrations → New registration*. Name
it, choose *Accounts in any organizational directory and personal Microsoft accounts*, and under
*Redirect URI* pick **Web** and paste the URI below. Then *Certificates & secrets → New client
secret*: copy the **Value** column the moment it appears; the *Secret ID* next to it will not work.

**Redirect URI to set there (platform: Web):**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/microsoft/callback
```

**Details:** scopes are `openid email profile`. The secret expires — 24 months at most — and sign-in
stops on that day, so put the expiry date in a calendar. No API permission needs granting; the
OpenID scopes are consented at sign-in.

**Check:** `/api/whoami` shows `"key":"microsoft","enabled":true`.

---

## Chapter 4 — Facebook

**Set these two:**

| Name | Value |
| --- | --- |
| `FACEBOOK_CLIENT_ID` | the *App ID* |
| `FACEBOOK_CLIENT_SECRET` | the *App Secret* (press *Show*) |

**Where to get them:** <https://developers.facebook.com/apps> → *Create app* → type **Consumer** →
add product **Facebook Login** → *Settings*. Both values are under *App settings → Basic*.

**Valid OAuth Redirect URI to add there:**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/facebook/callback
```

In the same *Facebook Login → Settings* page turn on **Client OAuth Login** and **Web OAuth Login**.
**Details:** scopes are `email public_profile`. Facebook returns an address only if the person granted
the e-mail permission and it is verified; if it does not, that visitor is identified by their Facebook
id. While the app is in *Development* mode only admins, developers and testers can sign in — switch to
**Live** for the public. Facebook requires HTTPS, which the workers.dev address is.

**Check:** `/api/whoami` shows `"key":"facebook","enabled":true`.

---

## Chapter 5 — Instagram

**Set these two:**

| Name | Value |
| --- | --- |
| `INSTAGRAM_CLIENT_ID` | the *Instagram App ID* |
| `INSTAGRAM_CLIENT_SECRET` | the *Instagram App Secret* |

**Where to get them:** <https://developers.facebook.com/apps> → your app → add product **Instagram** →
*API setup with Instagram login*. The two values are on that page (*Instagram App ID*, *Instagram App
Secret*, press *Show*).

**Redirect URI to add there:**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/instagram/callback
```

**Details:** scope is `user_profile`. The Instagram login API returns **no e-mail**, so an Instagram
visitor is identified by their account id and will not merge with their Google or GitHub account. If
e-mail merging matters more than having the button, leave this chapter unset — the button then shows
greyed, which is harmless.

**Check:** `/api/whoami` shows `"key":"instagram","enabled":true`.

---

## Chapter 6 — X / Twitter

**Set this one only:**

| Name | Value |
| --- | --- |
| `X_CLIENT_ID` | the *Client ID* from the app's OAuth 2.0 settings |

No secret is needed: X works as a public OAuth 2.0 client and the Worker sends PKCE. If you do set
`X_CLIENT_SECRET` as well, it is used too.

**Where to get it:** <https://developer.x.com/en/portal/dashboard> → *Projects & Apps* → your app →
*User authentication settings → Set up*. App permissions: *Read*. Type of app: **Public client** (or
*Confidential client* if you have a secret). Callback URI: the one below, type *Web*. Copy the
**Client ID**.

**Callback URI to set there:**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/x/callback
```

**Details:** scope is `users.read`; the free developer tier is enough. X returns **no e-mail**, so an X
visitor is identified by their account id and does not merge with the others.

**Check:** `/api/whoami` shows `"key":"twitter","enabled":true` — the key stays `twitter`, the variable
is `X_CLIENT_ID`.

---

## Chapter 7 — OpenAI moderation

**Set this one:**

| Name | Value |
| --- | --- |
| `OPENAI_API_KEY` | a project key, starts `sk-` |

**Where to get it:** <https://platform.openai.com/api-keys> → *Create new secret key* → copy it (shown
once). A project key with no extra permissions is enough; moderation is a standard endpoint.

**Details:** nothing to register, no redirect URI. The key is used only after the free local rules and
the kick check, so an obvious violation costs nothing. The model is `omni-moderation-latest`. A
violation it flags is enforced: the message is not posted, the author is kicked, and the crown is
suspended until cleared. Without the key the gate still filters locally; it just cannot enforce the
OpenAI verdict. Spending is capped by `MODERATION_DAILY_LIMIT` (chapter 9).

**Check:** post an obviously abusive message from a test account; it should be refused rather than
posted.

---

## Chapter 8 — The site's own settings (plain variables)

These are **not secret**: type them as *Text* variables, no *Encrypt*. All four are optional — the
Worker runs with the defaults.

| Name | Default if absent | What it changes |
| --- | --- | --- |
| `SITE_TITLE` | `LaeGOS Connector` | title in the page and in the plugin manifest |
| `BOT_NAME` | `Laegna SpiReason bot` | name of the always-verified bot account |
| `PRESENCE_RINGS` | `600,3600,21600,86400` | presence rings in seconds: 10 min, 1 hour, 6 hours, 24 hours |
| `MODERATION_DAILY_LIMIT` | `400` | paid moderation calls allowed per UTC day |
| `PUBLIC_ORIGIN` | empty | set to `https://spireasonwebsiteconnector.tambetvali.workers.dev` so manifest and OpenAPI links are absolute |

---

## Chapter 9 — Checking the whole setup

Open this in a browser:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/whoami
```

Each provider reports `enabled`, `hasId` and `hasSecret`, so the answer says exactly which half is
missing. Then open `/chat` and reload: enabled providers get a glowing dot and sign you in on one tap;
the rest stay grey with a tooltip naming the secret they need.

Health of the whole Worker:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/health
```
