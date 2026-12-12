# Environment variables

Everything the Worker reads, where each value comes from, and what breaks without it.

Live deployment: <https://spireasonwebsiteconnector.tambetvali.workers.dev>

Set a secret with `wrangler secret put NAME`, or in the dashboard under
**Workers & Pages → laegos-connector → Settings → Variables and Secrets**.
Plain variables live in `wrangler.toml` under `[vars]`; edit and redeploy, or override them in the dashboard.

---

## 1. What works with nothing set

| Capability | Needs | State on the live Worker |
| --- | --- | --- |
| Site, chat, pluglet, WebSockets | nothing | working |
| MCP view and edit surfaces | nothing | working |
| Presence, 6-bit status, crowns, link books | nothing | working |
| Spam gate, local rules | nothing | working |
| OpenAI moderation (enforced violations) | `OPENAI_API_KEY` | not set |
| Sign-in: Google, GitHub, Microsoft, Facebook, Instagram | id + secret each | not set |
| Sign-in: X | id only (public client, PKCE) | not set |

The three Durable Objects (`REGISTRY`, `CHAT`, `SPAM`) are declared in `wrangler.toml` and created by
Cloudflare on the first deploy: nothing to buy, no database to create, no card. Static assets are
served from `public/`. This is why the site is already up without any configuration.

---

## 2. Identity providers

Two secrets per provider, named `<PROVIDER>_CLIENT_ID` and `<PROVIDER>_CLIENT_SECRET`.
X is a public OAuth 2.0 client and needs only its id.

```bash
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET
wrangler secret put GITHUB_CLIENT_ID
wrangler secret put GITHUB_CLIENT_SECRET
wrangler secret put MICROSOFT_CLIENT_ID
wrangler secret put MICROSOFT_CLIENT_SECRET
wrangler secret put FACEBOOK_CLIENT_ID
wrangler secret put FACEBOOK_CLIENT_SECRET
wrangler secret put INSTAGRAM_CLIENT_ID
wrangler secret put INSTAGRAM_CLIENT_SECRET
wrangler secret put X_CLIENT_ID
```

The redirect URI to register at every provider has the same shape:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/google/callback
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/github/callback
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/microsoft/callback
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/facebook/callback
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/instagram/callback
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/x/callback
```

**The e-mail is the identity.** Whichever provider a person signs in with, the address it returns
is their user id, so the same person through Google and through GitHub is one record with one set of
bits. A provider that returns no e-mail (X, Instagram) is identified by its account id and will not
merge with the others.

### Google

Console: <https://console.cloud.google.com/apis/credentials> → **APIs & Services → Credentials**.
*Create credentials → OAuth client ID → Web application*, and put the google callback above in
*Authorized redirect URIs*. If the project has no consent screen yet, fill **OAuth consent screen**
first (External, app name, your e-mail), otherwise the client cannot be created. Copy the client id
and client secret. Scopes used: `openid email profile`, which need no review. In *Testing* mode only
accounts you add as test users can sign in; *Publish app* opens it to anyone.

### GitHub

<https://github.com/settings/developers> → **OAuth Apps → New OAuth App**. Homepage URL: the site.
Authorization callback URL: the github callback above. Copy **Client ID**, then
**Generate a new client secret** (shown once). Scopes used: `read:user user:email`; the address comes
from `/user/emails`, so a private address still resolves.

### Microsoft

<https://entra.microsoft.com> → **App registrations → New registration**. Supported account types:
any organization and personal Microsoft accounts. Redirect URI: **Web** → the microsoft callback
above. Then **Certificates & secrets → New client secret** — copy the secret **Value**, not the
Secret ID, and note the expiry (24 months at most). The client id is on the app's Overview page.

### Facebook

<https://developers.facebook.com/apps> → **Create app** → type *Consumer*. Add product
**Facebook Login → Settings**, put the facebook callback in *Valid OAuth Redirect URIs*, and enable
*Client OAuth Login* and *Web OAuth Login*. App ID and App Secret are under **App settings → Basic**.
The `email` field comes back only if the person granted it and their address is verified, and while
the app is in *Development* mode only admins, developers and testers can sign in — switch to *Live*
for the public. Facebook requires HTTPS, which the workers.dev address is.

### Instagram

Same portal → your app → add product **Instagram** → *API setup with Instagram login*. Add the
instagram callback as the redirect URI, copy the **Instagram App ID** and **App Secret**. Scope used:
`user_profile`. The Instagram login API does **not** return an e-mail, so those visitors are
identified by account id and will not merge with their other accounts.

### X (Twitter)

<https://developer.x.com/en/portal/dashboard> → **Projects & Apps**. Turn on *OAuth 2.0* with
*Public client* (no secret needed) or *Confidential client*. Redirect URI: the x callback above,
type *Web*. Scope used: `users.read`. X does not give an e-mail either, so an X visitor is identified
by account id. The free developer tier is enough for sign-in.

---

## 3. Moderation

```bash
wrangler secret put OPENAI_API_KEY
```

From <https://platform.openai.com/api-keys> → *Create new secret key*.

Used only by the spam gate, and only **after** the local rules and the kick check, so an obvious
violation costs nothing. Model: `omni-moderation-latest`. A violation it flags is enforced: the
message is not posted, the author is kicked, and the crown is suspended until it is cleared. Without
the key the gate still works locally; it simply cannot enforce the OpenAI verdict.

---

## 4. Variables

| Name | Default | What it does |
| --- | --- | --- |
| `SITE_TITLE` | `LaeGOS Connector` | Title in the page and the plugin manifest. |
| `BOT_NAME` | `Laegna SpiReason bot` | Name of the always-verified bot account. |
| `PRESENCE_RINGS` | `600,3600,21600,86400` | Presence rings in seconds: 10 minutes, 1 hour, 6 hours, 24 hours. |
| `MODERATION_DAILY_LIMIT` | `400` | Paid moderation calls the gate may make per UTC day. |
| `PUBLIC_ORIGIN` | empty | Absolute base for manifest and OpenAPI links. Set it to `https://spireasonwebsiteconnector.tambetvali.workers.dev` so other tools see full URLs. |

Bindings, not variables — created by `wrangler.toml`, nothing to fill in:

| Binding | Kind | Holds |
| --- | --- | --- |
| `REGISTRY` | Durable Object | users, bits, crowns, votes, reports, link books |
| `CHAT` | Durable Object | messages, presence, rooms |
| `SPAM` | Durable Object | gate rules, flags, daily moderation budget |
| `ASSETS` | Static assets | everything under `public/` |

---

## 5. Checking a configuration

`GET /api/whoami` answers with each provider's state, so you can see which half is missing:

```json
{"id":null,"anonymous":true,"providers":[
  {"key":"google","label":"Google","enabled":false,"hasId":false,"hasSecret":false},
  {"key":"x","label":"X / Twitter","enabled":false,"hasId":false,"hasSecret":false}]}
```

A provider is enabled when its id is present **and** its secret is present, or it is a public client
(X). Reload `/chat` afterwards: the sign-in buttons light up.

Other checks:

```bash
curl https://spireasonwebsiteconnector.tambetvali.workers.dev/api/health
curl -X POST https://spireasonwebsiteconnector.tambetvali.workers.dev/mcp/view \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## 6. Other hosts

The same code runs on Node (`src/run.js`, `api/index.mjs`), where the variables differ:

| Name | Used on | What it does |
| --- | --- | --- |
| `PORT` | Node | Port the server listens on. |
| `STORE_DIR` | Node | Folder for the JSON-file store when no database is set. |
| `DATABASE_URL` | Node | Postgres connection string, if you have one. |
| `MONGODB_URI` | Node | MongoDB Atlas connection string, used when there is no Postgres. |
| `MONGODB_DB` | Node | Database name for Atlas (default `laegos`). |
| `PUBLIC_ORIGIN` | all | As above. |

On Vercel there are no long-lived sockets: the chat falls back to `POST /api/post` and
`GET /api/messages`, and state is kept in memory per instance, so it resets on a cold start.
Cloudflare is the host where the chat is real.
