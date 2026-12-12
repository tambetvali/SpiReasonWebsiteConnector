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

## Chapter 0 — MongoDB Atlas (the database)

This is the store that keeps chats, registered pages and repos, profiles and link books **across
restarts**. Without it the Node/Vercel deployment keeps state in memory and loses it on a cold start.
The Cloudflare deployment keeps its own SQLite Durable Objects and does not need this.

**Set these two:**

| Name | Value |
| --- | --- |
| `MONGODB_URI` | `mongodb+srv://user:password@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority` |
| `MONGODB_DB` | `laegos` (optional; this is the default) |

**Where to get them:** <https://cloud.mongodb.com> → create a free account → *Create* a cluster,
choose **M0 Free** (512 MB, no card, never expires) → *Database Access* → *Add New Database User*,
pick **Password** authentication, write the user and password down → *Network Access* → *Add IP
Address* → **Allow access from anywhere** `0.0.0.0/0` (a serverless host has no fixed address) →
*Database → Connect → Drivers* and copy the connection string, replacing `<password>` with the one
you wrote down.

**Details:** the store keeps everything under one `kv` collection with an `updatedAt` stamp, so a
single document per area (`chat`, `links`, `registry`) is readable in the Atlas browser. Chats, the
registered pages and their summaries, profiles and link books all live there. Put this on the host
that runs `src/run.js` (Render, a VPS, Vercel) as `MONGODB_URI`; on Cloudflare the equivalent is the
Durable Object SQLite, which needs nothing.

**A third, optional value — `MONGODB_CERT`:**

| Name | Value |
| --- | --- |
| `MONGODB_CERT` | the cluster's CA certificate, as PEM text or base64 of it |

Most free **M0** clusters need nothing: their connection string ends in `mongodb.net/?retryWrites=true&w=majority`
and the certificate chain is the public one, so Node verifies it with the system roots and you are done.
You only need this for a cluster that hands out its own certificate — a private or dedicated cluster, or
a connection string that fails with `MongoServerError: unable to verify the first certificate` or
`SSL routines: certificate verify failed`. Then paste the certificate from Atlas (*Database → Connect →
Drivers → TLS/SSL certificate*, download the `.pem`) into `MONGODB_CERT` as text, or as its base64 if the
value must be one line. It is added beside the system roots, not instead of them, and
`tlsAllowInvalidCertificates` stays off — the certificate is trusted, not the check skipped.

**About the 24 months:** a CA certificate is not a login and does not expire your data. The cluster's own
certificate rotates long before it lapses, and the public roots Atlas issues from are renewed by the
library; the 24-month date on the file you downloaded only says when that copy should be fetched again.
If it ever does lapse, replace the value — the store is untouched, because nothing is encrypted with it.
What *does* expire on a free tier is nothing at all: M0 has no expiry date.

**Check:** start the server and read its first log line — `[store] mongodb atlas: laegos`. With no
`MONGODB_URI` it says `[store] json files in ./data` instead. A bad or unrelated certificate shows up
right there as a connect error, before the site starts answering.

---

## Chapter 1 — Google

> Google asks for a phone number for verification on new accounts. Without a phone, use **GitHub**
> (chapter 2) or **Microsoft** (chapter 3) as the first sign-in: neither needs one. Nothing else on
> this page depends on Google.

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

**The error is not a bug on this site.** GitHub answers *"the redirect_uri is not associated with this
application"* (in the visitor's language) whenever the callback URL registered on the OAuth App differs
by a character from the one the Worker sends. It is exact — scheme, host, path, no trailing slash,
no port — so `http://` instead of `https://`, a missing `/auth/github/callback`, an extra `/`, or a
preview host in the box all produce it. Open <https://github.com/settings/developers>, press your app,
and put the line below in *Authorization callback URL* alone (one app holds one callback):

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/github/callback
```

If the app's *Homepage URL* is empty GitHub also refuses to save, so fill it with
`https://spireasonwebsiteconnector.tambetvali.workers.dev` while you are there. Then sign in again from
`/chat`: the consent screen appears in the frame inside the page.

**Check:** `/api/whoami` shows `"key":"github","enabled":true`. Half a key shows as
`hasId:false, hasSecret:true` or the other way round, and the chat says which name to add.

**Kept in `wrangler.toml` too.** The client id is not a secret — it travels in every authorize URL —
so it is written into `[vars]` in the repo. A redeploy from the file then cannot drop it, which is
what happened once: a Wrangler sync prompt redeployed without the dashboard-only variable and the
button vanished. The secret stays out of the repo and is set only with `wrangler secret put`.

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

X names its keys differently from every other provider. The app page shows three values; two of them
are the ones this site needs, and the third is not used at all.

| What X calls it | Where it goes | Needed? |
| --- | --- | --- |
| **Consumer Key** | `X_CLIENT_ID` | yes — this *is* the client id |
| **Consumer Key Secret** | `X_CLIENT_SECRET` | yes, since you have one |
| **Bearer Token** | nowhere | no — it is for reading the API without a user |

There is no value labelled "Client ID" on that page. The Consumer Key plays that part; X's newer
*OAuth 2.0 Client ID and Client Secret* box, when the app shows one, is the same thing under another
name. The Bearer Token is app-only authentication — it lets a server read public data with no user —
and this site never sends it: every request carries the visitor's own token, which is what signing in
produces.

**Set these two:**

```
X_CLIENT_ID       = the Consumer Key
X_CLIENT_SECRET   = the Consumer Key Secret
```

Both as Worker secrets (*Settings → Variables and Secrets → Add → Encrypt*), or with
`wrangler secret put X_CLIENT_ID` and `wrangler secret put X_CLIENT_SECRET`.

**Before the first sign-in, X also needs the app configured for user authentication:**
<https://developer.x.com/en/portal/dashboard> → *Projects & Apps* → your app → *User authentication
settings → Set up*. App permissions: **Read**. Type of app: **Web App, Automated App or Bot**
(confidential client — you have a secret). Callback URI, type *Web*:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/x/callback
```

A free X app may refuse to save a callback URI at all; the sign-in then fails at X, not at this site,
and nothing on this page can change that — X requires a paid tier for OAuth 2.0 user authentication
on some accounts.

**Details:** scope is `users.read tweet.read offline.access`, PKCE is sent, and X returns **no e-mail**,
so an X visitor is identified by their account id and does not merge with the same person's GitHub or
Microsoft sign-in.

**Check:** `/api/whoami` shows `"key":"twitter","enabled":true,"hasId":true,"hasSecret":true` — the key
stays `twitter`, the variables are `X_*`.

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
missing. Then open `/chat` and reload: **only registered providers are offered** — an unregistered one
does not appear at all, neither grey nor disabled. When none is registered the chat says so in one
line instead of showing dead buttons.

Health of the whole Worker:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/health
```
