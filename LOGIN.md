# Signing in: why it is an e-mail code now

Short version: **every provider connector is switched off, X included.** Sign-in is an e-mail code,
and it is the only way in until the connectors are studied again. X was left on for one build and it
still failed on a real machine, so it is off too. Sign-in is an e-mail address and a
six-digit code. Every connector's code is still in the repository, wired and tested, and one variable
turns any of them back on when the reason below no longer applies.

```
CONNECTORS=github,google      # names the providers to offer; unset means none at all
```

---

## What was actually tested

The chain was checked live, not reasoned about: the neocities page, the frame inside it, the Worker's
`/auth/...` routes, and the providers' own answers.

| Step | Result |
| --- | --- |
| `https://spireason.neocities.org/chat/` | loads; the frame inside it loads |
| `…workers.dev/chat` | renders, sign-in controls present |
| `…workers.dev/auth/github` | `302` to `github.com/login/oauth/authorize` with the right client id and callback |
| GitHub's answer | **its own sign-in form**, then (after a login) a consent screen — never reached from a visitor who is not signed in to GitHub |
| `…workers.dev/auth/twitter`, `/auth/x` | `302` to `x.com/i/oauth2/authorize` with the Consumer Key |
| X's answer | refuses for a free app; its *User authentication settings* will not even save a callback URI on some accounts |
| Google | asks for a phone number on a new account; the owner has none |
| The frame on neocities | renders **intermittently**: sometimes the chat, most of the time an empty rectangle, and a click inside it does nothing |

## Why each of those is a dead end, in plain words

**An embedded frame cannot complete a provider round trip.** OAuth wants to leave the page, show the
provider's own screen, and come back. Inside a frame that becomes a third-party window: browsers block
its cookies, several providers refuse to be framed at all, and the page you see is a blank or grey box.
There is no code change that makes a cross-origin consent screen behave inside a small frame.

**Providers refuse the site, not the other way round.** GitHub's "redirect_uri" refusal is a
character-level mismatch in the app's registered callback; X refuses OAuth 2.0 user sign-in on free
apps; Google requires a phone for a new account. Each is fixable on the provider's side, by someone
signed in there, with an account in good standing — not by this site.

**Every one of them adds a dependency that can break a visitor's login.** One provider outage, one
policy change, one expired app secret, and the chat becomes read-only for everyone.

**The e-mail code has none of those properties.** It works inside a frame (no navigation at all), it
needs no provider account, and it works on a phone.

## What the e-mail sign-in is

1. The visitor types an address in the chat.
2. `POST /api/email/start` makes a six-digit code, keeps it fifteen minutes, and mails it.
3. `POST /api/email/verify` checks the code and sets the same session cookie a provider would have set.
4. The address **is** the identity, exactly as before: one address, one user, one set of bits.

Limits, on purpose: one letter a minute per address, six wrong guesses, fifteen minutes to live.
Codes are held in the Worker's memory, so a restart forgets them — ask again.

## A password, after the first code

The code is the proof; the password is the habit. A visitor's first sign-in is a code, and right after
it the chat offers **"Choose a password (8+)"**. From then on:

- *Sign in with a password instead* → address and password, no letter, no waiting.
- A forgotten password is reset the same way it was first set: ask for a code, then choose a new one.
- The password is stored as **PBKDF2-SHA256, 100 000 rounds, a random 16-byte salt**, in the Registry
  Durable Object, in its own `passwd` table — never in the user record, so no catalog listing, profile
  export or MCP answer can carry it.
- A wrong address and a wrong password give the same answer, and an unknown address still costs the
  same work, so timing does not say who has an account.

Eight characters minimum, no other rule: a passphrase is better than a "strong" short password, and the
code path stays available to anyone who forgets.

## Sending the letter

**First, the one with no account anywhere.** Cloudflare's own Email Service sends the letter through a
binding — no provider, no key, no signup beyond the Cloudflare account this Worker already runs on:

1. *Compute → Email Service → Email Sending* → **Onboard Domain**, and pick a domain on the account.
2. Uncomment the three `[[send_email]]` lines at the bottom of `wrangler.toml`, deploy again.
3. Set `MAIL_FROM` to an address on that domain. Leave `MAIL_PROVIDER` empty.

**The catch is the free plan:** it writes only to destination addresses verified in the account
(*Email Service → Destination addresses*). For your own sign-in that is enough — and it is exactly why
a letter to a stranger's inbox still needs one of the three services below.

One of three free-tier services, all plain HTTPS, all free to start:

| `MAIL_PROVIDER` | Where to get the key | Free tier |
| --- | --- | --- |
| `brevo` | brevo.com → SMTP & API → API keys | 300 letters a day |
| `resend` | resend.com → API Keys | 100 letters a day, 3000 a month |
| `mailersend` | mailersend.com → Domains & API | 3000 letters a month |

```
MAIL_PROVIDER=brevo
MAIL_API_KEY=<the key>
MAIL_FROM=LaeGOS Connector <no-reply@yourdomain>
```

`MAIL_FROM` must be an address the service has verified — a domain you own, or the sandbox address the
service gives you. A letter from an unverified sender is dropped by the service, not by this site.

**With no mail service set at all the site still works**: the temporary password is printed in the
Worker log and shown in the chat marked as development. That is deliberate — it lets the whole site be
tested before any mail account exists.

**Nothing at all will send from a free host you do not own a domain on.** A `workers.dev` address cannot
be a sender, and a service that offers "free sending to anyone" without either a verified domain or a
verified recipient would be a spam relay; no provider does it. The four real options are: Cloudflare's
binding to your own verified address, a provider with a verified sender, a free sender domain from that
provider, or the password shown on the page (fine while the site is new).

## Should this site have its own mailbox?

Not for sending the sign-in code: the three services above send it, and a mailbox of its own would not
change that. A mailbox of its own is worth it for **receiving** — the address a user writes to when
something breaks — and the free choices that prune themselves are:

| Where | Free | Pruning |
| --- | --- | --- |
| Gmail | yes | none automatic; filters can delete after 30 days |
| Zoho Mail (own domain) | 5 GB, 1 user | rules that delete after N days |
| Proton Mail | 1 GB | none automatic, but nothing is scanned |
| Cloudflare Email Routing | unlimited forwarding | forwards, keeps nothing — the cleanest: mail never sits anywhere |

Cloudflare Email Routing is the one that fits this project: the domain is already at Cloudflare, it
forwards `bot@yourdomain` to your own inbox, stores no message at all, and costs nothing. The letter
the user receives comes from the mail service, not from that address — the address is for replies.

## Hugging Face instead of OpenAI

OpenAI moderation wants a paid account; the free option is Hugging Face Inference:

```
HF_TOKEN=hf_...
HF_MODERATION_MODEL=unitary/toxic-bert     # the default
HF_MODERATION_THRESHOLD=0.85               # >= this is an enforced violation
```

The gate still checks in the same order — a fresh enforced violation is kicked first, then the local
rules (links, shouting, low-information repeats), and only then the model. The model's score at or
above the threshold becomes **Violation** (an enforced bit); between three-quarters of it and the
threshold it becomes **Suspicious** (a soft bit anyone may hide). The daily budget still applies
(`MODERATION_DAILY_LIMIT`), because free tiers rate-limit.

`OPENAI_API_KEY` keeps working if it is ever present; `HF_TOKEN` wins when both are set.

## What is left in place for the day connectors come back

- `src/auth.js` — every provider, complete: authorize URL, token exchange, PKCE for X, userinfo, the
  session cookie, the return path. `CONNECTORS=github` makes GitHub appear again in the chat and on the
  site, with no other change.
- `/api/providers` still answers for all six, with `disabled: "connectors are off"`, so a client can see
  what exists.
- `/auth/<provider>` answers `403` with the reason and a link to sign in by code, instead of a dead end.

Nothing was deleted. Turning one back on is a variable, not a rewrite.
