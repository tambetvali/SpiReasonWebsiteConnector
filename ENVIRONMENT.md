# External dependencies — the dashboard manual

Everything is set on one page:

**<https://dash.cloudflare.com/8e95162c27692f134460856354edaeb2/workers/services/view/spireasonwebsiteconnector/production/settings>**

It has two sections. Use both:

- **Runtime Variables and Settings** — the plain variables (table below) and every secret. A secret is
  added the same way as a variable: *Add variable* → type the name → paste the value → **Encrypt** →
  *Save and deploy*.
- **Bindings** — nothing to add. `REGISTRY`, `CHAT`, `SPAM` (Durable Objects) and `ASSETS` (static
  files) come from `wrangler.toml` and are already there. Leave them alone.

After saving, open `/chat` and reload. Each chapter below is complete on its own: the variables, where
the value comes from, the traps, and how to check it worked.

**Resend is the mail service this project uses**, and its key is already in the Worker as the secret
`RESEND_API_KEY` (chapter 1). Nothing else has to be added for a letter to leave, apart from `MAIL_FROM`
once you own a domain.

**Every outside service, in one table:**

| Dependency | Needed for | Free? | Variable |
| --- | --- | --- | --- |
| **Resend** | the sign-in letter | yes, 100 a day / 3,000 a month | `RESEND_API_KEY` (secret) |
| Cloudflare Email Service | an alternative sender, no other account | free plan: verified addresses only; $5/mo for strangers | `EMAIL` binding or `CLOUDFLARE_API_TOKEN` |
| Hugging Face | moderation | yes | `HF_TOKEN` |
| Postgres (optional) | state on a Node host, if you want a database there | yes | `DATABASE_URL` |
| OpenAI | moderation, the alternative engine | no, paid | `OPENAI_API_KEY` |
| Google, GitHub, Microsoft, Facebook, Instagram, X | provider sign-in — **all off** | conditions attached, see the section before chapter 5 | `*_CLIENT_ID` / `*_CLIENT_SECRET` |

**The order matters.** Chapter 1 is what the live site needs (a letter cannot leave without it).
Chapter 2 is moderation, which is **off until a key is given**. Chapter 3 is the store, which needs
nothing. Chapter 4 is the other moderation engine. Chapters 5 to 10 are the six provider logins, each
behind the `CONNECTORS` switch.

**The two login switches** — the whole login system, in one place:

| Switch | Default | What it does |
| --- | --- | --- |
| `EMAIL_LOGIN` | `on` | the e-mail letter: address, letter, link, optional password. `off` removes it. |
| `CONNECTORS` | `off` | `github`, a list (`github,google`), or `all`. A provider also needs its own keys. |

A provider button appears only when both are true: it is named in `CONNECTORS` **and** its
`*_CLIENT_ID` / `*_CLIENT_SECRET` are set. `GET /api/config` answers with the result, so this manual,
the page and the code cannot drift apart. With both off, the site is read-only and the page says so.

---

## What needs nothing

The site, the chat, the WebSockets, presence, the 6-bit status, crowns, link books and both MCP
plugins (`/ChatViewPlug`, `/ChatEditPlug`) work with no configuration at all. Sign-in needs a mail
service (chapter 1); moderation is better with a Hugging Face token (chapter 2); the database
(chapter 3) is what makes a Node or Vercel deployment survive a restart.

---

## Chapter 1 — Mail for the sign-in letter

This is the one value the site needs to let people in. Sign-in is an e-mail address and a temporary
password; the letter that carries it has to be sent by something.

**Already set: `RESEND_API_KEY`.** It is in the Worker as a secret, and the code uses it without being
told which service it is. Two optional values shape it:

| Name | Value |
| --- | --- |
| `RESEND_API_KEY` | **set** — a secret from <https://resend.com/api-keys> |
| `MAIL_FROM` | `LaeGOS Connector <letters@yourdomain>` — optional at first: with none, Resend's own test sender `onboarding@resend.dev` is used |
| `MAIL_PROVIDER` / `MAIL_API_KEY` | only for a different service (`brevo`, `resend`, `mailersend`); they win over `RESEND_API_KEY` |

**Resend's test sender writes only to the address the Resend account was registered with.** That is the
free rule of that service, and it is enough for your own sign-in: verify nothing, add nothing, and the
letter arrives at that inbox. To write to anyone else, verify a domain in Resend and set `MAIL_FROM` to
an address on it.

**Where to get them:** create a free account at the service you choose, verify the sender address (or
the domain) it asks for, and copy its API key:

| `MAIL_PROVIDER` | Page | Free tier |
| --- | --- | --- |
| `brevo` | <https://app.brevo.com> → *SMTP & API* → *API keys* | 300 letters a day |
| `resend` | <https://resend.com> → *API Keys* | 100 a day, 3000 a month |
| `mailersend` | <https://app.mailersend.com> → *Domains* → *API tokens* | 3000 a month |

`MAIL_FROM` must be an address the service has verified. A letter from an unverified sender is dropped
by the service, not by this site — the chat then says the letter could not be sent.

**Two Cloudflare routes, and their prerequisites said plainly.**

*Route A — the binding (`EMAIL`).* No other account, no key. What it requires, all of it:

1. **The domain must use Cloudflare DNS** — a zone in this account. `workers.dev` does not qualify.
2. *Compute → Email Service → Email Sending* → **Onboard Domain** for that zone.
3. Uncomment `[[send_email]]`, `name = "EMAIL"`, `remote = true` at the bottom of `wrangler.toml`,
   set `MAIL_FROM` to an address on that domain, deploy again.
4. **On the Workers Free plan the binding sends only to verified destination addresses**
   (*Email Service → Destination addresses*). Sending to anyone else needs the **Workers Paid plan,
   from $5 a month, which includes 3,000 letters a month.**

So the binding is exactly right for your own sign-in and for testing, and it is not a way to mail
strangers on the free plan. That is Cloudflare's rule, not a setting here.

*Route B — the REST API with a token.* No domain of its own and no dashboard step beyond a token:

| Name | Value |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | the account id from the dashboard URL |
| `CLOUDFLARE_API_TOKEN` | a token with **Email Sending: Edit** — **Encrypt** |

The site then posts the letter to Cloudflare's own API. The same plan rule applies to where it may go,
and the page says which rule stopped a letter instead of guessing.

**Details:** there is no other way in. No mail service means no letters, and the page says so plainly
(*"The sign-in letter could not be sent just now. Nothing was created."*) — it never prints a link, a
code or a temporary password. That is deliberate: one real letter is the only door, so the page can
never be used to find out who has an account.

**Check:** in `/chat`, type your address, click **Send the sign-in letter by e-mail**, and press Enter
(the button does the same). The line says *"Open the letter we sent to …"*; the letter arrives within a
few seconds, its link signs you in and opens the page where you set a password.

**One limit worth knowing:** with Resend's test sender (`onboarding@resend.dev`) a letter can only be
delivered to the address the Resend account itself belongs to. To sign in anybody else, verify a domain
in Resend (*Domains → Add domain*) and set `MAIL_FROM` to an address on it, e.g.
`LaeGOS Connector <hello@yourdomain>`.

---

## Chapter 2 — Hugging Face moderation (free)

The site checks a message before it is posted. OpenAI's moderation wants a paid account; Hugging Face
Inference has a free tier and does the same job, so this is the default.

**Set this one:**

| Name | Value |
| --- | --- |
| `HF_TOKEN` | a token with *read* rights — **Encrypt** |

**Optional, with defaults:**

| Name | Default | Meaning |
| --- | --- | --- |
| `HF_MODERATION_MODEL` | `unitary/toxic-bert` | any text-classification model on the Hub |
| `HF_MODERATION_THRESHOLD` | `0.85` | score at or above this is an enforced **Violation** |
| `MODERATION_DAILY_LIMIT` | `400` | calls a day, so a free tier is never run dry |

**Where to get it:** <https://huggingface.co/settings/tokens> → *New token* → type **Read** → copy it.

**Moderation is off until this chapter's token (or chapter 4's key) is given.** `MODERATION=auto`
(default) takes Hugging Face when `HF_TOKEN` is set, else OpenAI when `OPENAI_API_KEY` is set, else
nothing; `MODERATION=huggingface`, `openai` or `off` forces the choice. `/api/config` reports which
engine is live.

**Details:** the local rules run first (links, shouting, low-information repeats), so the free tier is
not spent on obvious cases. A fresh enforced violation is kicked before any check at all. Between
three-quarters of the threshold and the threshold a message becomes **Suspicious** — a soft bit anyone
may hide — and at or above it, **Violation**, an enforced bit. With no token the site still works: the
local rules alone decide, and the log says *no moderation key set*.

**Check:** post a message with a link in `/chat`; it comes back marked suspicious. With `HF_TOKEN` set
and a genuinely abusive line, it comes back red as a violation.

---

## Chapter 3 — where the data lives (nothing to set up)

There is no database to register for, and no account to create. The deployed site keeps its data
**on the hosting server itself**:

| Where | What it is | Who needs to set it up |
| --- | --- | --- |
| Cloudflare Durable Objects (SQLite) | the registry, the chat, the moderation gate — the whole site's state | nobody: it is part of the Worker and is created on the first request |
| `./data/*.json` (only on a Node host) | the same state, as plain files, when the site runs from `src/run.js` | nobody: it is the default |

On Cloudflare there is nothing to configure at all. The Durable Objects are declared in
`wrangler.toml`, they are free on the plan this project uses, and they keep their rows across
deploys — a new version of the code does not touch them.

A Node host keeps its state in `./data` unless `DATABASE_URL` names a Postgres. That is all; no
Atlas cluster, no connection string, no certificate.

**Check:** open the site and post a message; reload the page — the message is still there. That is
the store working. On a Node host the first log line says `[store] json files in ./data`.

---

## Chapter 4 — OpenAI moderation (optional, paid)

Hugging Face (chapter 2) is the default and costs nothing. OpenAI's moderation is better calibrated but
needs a funded account, so it is only used when its key is present — and `HF_TOKEN` wins if both are set.

| Name | Value |
| --- | --- |
| `OPENAI_API_KEY` | a key from <https://platform.openai.com/api-keys> — **Encrypt** |

**Details:** the model is `omni-moderation-latest`; a flagged message becomes an enforced **Violation**,
with the categories that fired kept as the reason. The same `MODERATION_DAILY_LIMIT` guards it.

**Check:** with the key set and `HF_TOKEN` absent, post an abusive line in `/chat`: it comes back red.

---

## The provider logins are off — read this before the last chapters

Six provider buttons exist in the code and **none of them is offered**, because each one refused to
complete a sign-in from this site. They are not free in the sense that matters here: free of cost is
not free of conditions, and every one of them asks for an account, an application, a phone, a paid
tier, or a browser behaviour that a chat embedded in a page cannot produce.

| Provider | What it demanded | Where it stops |
| --- | --- | --- |
| Google | a phone number to verify a new account | the owner has none, so the app cannot be created |
| GitHub | an OAuth App with an exactly matching callback; a signed-in GitHub session before any consent screen | "redirect_uri" or a plain sign-in form, never a consent screen from a fresh browser |
| Microsoft | an Azure AD application, a tenant, and an admin consent step | an account and a directory before anything works |
| Facebook | a Meta developer app, a business verification, and an app review for e-mail scope | verification takes days and asks for documents |
| Instagram | a business or creator account linked to a Facebook page | a personal account cannot be used at all |
| X / Twitter | OAuth 2.0 user authentication, which X reserves for paid tiers | its settings page refuses to save a callback URI on a free app |

On top of that, the chat lives in a frame on `spireason.neocities.org`. A provider's consent screen
inside a frame is a third-party window: browsers block its cookies, some providers refuse to be framed
at all, and what a visitor sees is an empty box. There is no code change on this side that fixes it —
the round trip has to leave the page, and in a frame it cannot.

So sign-in is by e-mail (chapter 1): it needs no provider, no account elsewhere, no phone, and it works
inside a frame because nothing navigates.

**Turning one back on** is one variable, not a rewrite. The code for all six is in `src/auth.js`,
complete:

```
CONNECTORS = "github"          # or "github,google" or "all"
```

With it set, that provider appears again in the chat and on the site, and `/api/providers` reports it as
enabled. The chapters below are kept in full for that day: each one lists the keys, the callback URI and
the traps. Until then they are reference, not instructions.

---

## Chapter 5 — Google (off)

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

## Chapter 6 — GitHub (off)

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

## Chapter 7 — Microsoft (off)

Sign-in is by e-mail (chapter 1). This chapter is reference for the day `CONNECTORS=microsoft` is set.

| Name | Value |
| --- | --- |
| `MICROSOFT_CLIENT_ID` | the *Application (client) ID* |
| `MICROSOFT_CLIENT_SECRET` | a client secret's **Value** |

**Where to get them:** <https://portal.azure.com> → *Microsoft Entra ID* → *App registrations* →
*New registration*. Name it, choose **Accounts in any organizational directory and personal Microsoft
accounts**, and put the callback below in *Redirect URI* (type **Web**). Then *Certificates & secrets* →
*New client secret* and copy the **Value** (the *Secret ID* is not it).

**Callback URI:**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/microsoft/callback
```

**Details:** scope is `openid email profile`; the Microsoft account type must include *personal
accounts* or ordinary users cannot sign in. Microsoft returns a real e-mail, so it merges with GitHub
and Google for the same person.

**Check:** `/api/whoami` shows `"key":"microsoft","enabled":true`.

---

## Chapter 8 — Facebook (off)

Sign-in is by e-mail (chapter 1). This chapter is reference for the day `CONNECTORS=facebook` is set.

| Name | Value |
| --- | --- |
| `FACEBOOK_CLIENT_ID` | the app's *App ID* |
| `FACEBOOK_CLIENT_SECRET` | the app's *App Secret* |

**Where to get them:** <https://developers.facebook.com/apps> → *Create app* → type **Consumer** →
*Settings → Basic*. Copy the App ID and App Secret, add the callback below under *Valid OAuth Redirect
URIs*, and switch the app **Live**.

**Callback URI:**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/facebook/callback
```

**Details:** asking for `email` needs *App Review* — a business verification with documents — before
the app works for people outside your own account. Until then only testers can sign in.

**Check:** `/api/whoami` shows `"key":"facebook","enabled":true`.

---

## Chapter 9 — Instagram (off)

Sign-in is by e-mail (chapter 1). This chapter is reference for the day `CONNECTORS=instagram` is set.

| Name | Value |
| --- | --- |
| `INSTAGRAM_CLIENT_ID` | the app's *Instagram App ID* |
| `INSTAGRAM_CLIENT_SECRET` | its *Instagram App Secret* |

**Where to get them:** <https://developers.facebook.com/apps> → your app → *Add product* →
*Instagram* → *API setup with Instagram login*. The Instagram account must be a **business or creator**
account, and Instagram returns no e-mail — a visitor is identified by account id, so it will not merge
with their other sign-ins.

**Callback URI:**

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/auth/instagram/callback
```

**Check:** `/api/whoami` shows `"key":"instagram","enabled":true`.

---

## Chapter 10 — X / Twitter (off)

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

## Chapter 11 — The site's own settings (plain variables)

These are **not secret**: type them as *Text* variables, no *Encrypt*. All four are optional — the
Worker runs with the defaults.

| Name | Default if absent | What it changes |
| --- | --- | --- |
| `SITE_TITLE` | `LaeGOS Connector` | title in the page and in the plugin manifest |
| `BOT_NAME` | `Laegna SpiReason bot` | name of the always-verified bot account |
| `PRESENCE_RINGS` | `600,3600,21600,86400` | presence rings in seconds: 10 min, 1 hour, 6 hours, 24 hours |
| `MODERATION_DAILY_LIMIT` | `400` | paid moderation calls allowed per UTC day |
| `PUBLIC_ORIGIN` | `https://spireasonwebsiteconnector.tambetvali.workers.dev` (set in `wrangler.toml`) | the site's own public address. **The sign-in letters take their link from it**, so it must be the deployed address and never localhost. When the domain changes, change this one line. |
| `EMAIL_LOGIN` | `on` | the e-mail letter, on or off |
| `CONNECTORS` | `off` | provider buttons: a list, or `all` |
| `MODERATION` | `auto` | which moderation engine, or `off` |
| `STORE` | `durable-objects` on Cloudflare; `json`, `postgres` or `mongodb` on Node | what `/api/config` reports as the store. A Node host may name it; nothing has to be set |

---

## Chapter 12 — Checking the whole setup

Open this in a browser:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/whoami
```

Then open `/api/config`:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/config
```

It answers with the login system as it really is — `email.on`, `connectors.on`, every provider with
its reason, `moderation.on` and its engine, and `store`. That one document is the truth for the page,
this manual and the code. Then open `/chat` and reload:

- the sign-in strip shows **one address box, one password box** and a *Sign in* button, nothing else;
- a partial address turns the line under them red: *"Enter your e-mail in a correct format."*;
- a complete one turns it into a link: *"Send the sign-in letter by e-mail."*;
- click it (or press Enter): *"Open the letter we sent to …"*, and the letter arrives;
- the link signs you in, and the composer appears **exactly where the sign-in boxes were**;
- the strip under the header names only registered users, and the header shows three counts —
  people, guesses, bots.

To prove the moderation chapter: post a message with a link (suspicious) and, if `HF_TOKEN` is set, an
abusive one (violation, red).

Health of the whole Worker:

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/health
```
