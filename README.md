# LaeGOS Connector — one Worker, four faces

Two MCP surfaces (`/mcp/view`, `/mcp/edit`), the profile webpage and the iframe chat, in
one Cloudflare Worker with SQLite-backed Durable Objects. Everything below is live code in
this folder; see `DESIGN.md` for the reasoning.

## The hoster: Cloudflare, not Render or Vercel

| | Render Free | Vercel Hobby | Fly.io Free | **Cloudflare Free** |
|---|---|---|---|---|
| Always up | sleeps after 15 min idle | yes | yes, **card needed** | **yes** |
| Live WebSocket chat | yes | **no** | yes | **yes, hibernating** |
| Database included | Postgres **expires in 30 days** | none | $4/mo of the $5 | **DO SQLite, 5 GB, no expiry** |
| Static bandwidth | 5 GB/mo | 100 GB | paid | **unlimited** |
| Commercial use | ok | **forbidden** | ok | ok |
| Card | no | no | **yes** | **no** |

Free limits (Cloudflare docs, Dec 2026): 100k requests/day, 13,000 GB-s/day DO duration,
5M row reads + 100k row writes a day, 5 GB SQLite, unlimited static assets. WebSocket
messages bill at 20:1 and a hibernated socket costs nothing. If the caps are ever reached,
Workers Paid is $5/month.

## The status: six bits, one hexagram

Lower trigram (the user's positive side): **Interesting 1, Verified 2, Trust 4**.
Upper trigram (flags): **Boring 8, Suspicious 16, Violation 32**.
Six bits make one hexagram, named by the King Wen sequence —
`Heaven above Earth` = 12 Standstill, `Earth above Heaven` = 11 Peace,
`Fire above Water` = 64 Before Completion, and so on. `Earth above Earth` is 2 Earth.
The profile shows the six lines, the number, the title and the image.

A profile with no positive bit and no flag shows as hexagram 2 (Earth); a profile carrying
flag bits but no positives decomposes into the upper trigram, which is the hexagram whose
upper and lower trigrams both name the same image (all six bits together read as Qian).
That is a reading, not an identity — the six bits, not the poem, are what the order uses.

- Ordering: trust, then verified, then interesting; ascending = larger-first,
  descending = smaller-first. Boring and suspicious never raise a profile.
- Every positive axis has a visibility switch; there is no bot that is trusted by force:
  "Laegna SpiReason bot" is verified by default and that bit is universal, but a user can
  drop the bot's verification in their own case, then their trust tables are their own.
- Scores are not universal: a vote counts through the voter's own bits, so a stranger's
  vote moves almost nothing and a trusted voter's moves a lot. Bot ratings are marked
  **suggested** and are used only until the user gives their own or trusts others.

## Flags and the OpenAI gate (credits guarded)

1. **Kick-out first.** An account with a fresh (24 h) enforced violation is turned away
   before any moderation call — no credits spent on repeat offenders.
2. **Local rules, free.** Links, promo patterns, shouting, low-information messages are
   flagged by regex, no API call.
3. **Paid check last, on a budget.** `OPENAI_API_KEY` and `MODERATION_DAILY_LIMIT`
   (default 400 calls/day); past the budget moderation is skipped rather than charged.

A violation found by the gate is written as **enforced** and is hard: red badge, message
not posted, cannot be hidden by anyone, whoever they trust. A violation reported by a
**trusted** user is enforced the same way; from anyone else it is only a suggestion.
Boring and suspicious are always soft and can be hidden in all cases.

## The chat

`/ws` is a hibernating WebSocket per room. Presence has four rings — now, 10 minutes,
1 hour, 6 hours, 24 hours — and presence writes are batched to stay inside the free row
budget. Reading is by window (10 min, 1 h, 6 h, 24 h) and sortable by time, interest,
trust or verification, with flag bits hidden by default. Every message takes T/V/I votes
and B/S/! reports. Anonymous visitors are asked once whether to show them; the answer is
cached in `localStorage` for a day and re-asked after pruning.

## MCP surfaces

`/mcp/view` (no login): `list_users`, `get_user`, `list_rooms`, `read_messages`, `presence`.
`/mcp/edit` (bearer token): all of the above plus `set_status`, `set_bits`, `report`,
`hide_flags`, `set_visibility`, `post_message`.

```sh
curl -s https://<worker>/mcp/view -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Routes

```
/                     webpage: catalog, profiles, bits, visibility, link books
/chat                 iframe chat (also opens in a tab or window)
/ws?room=lobby        chat socket
/mcp/view /mcp/edit   MCP servers
/api/*                JSON for the webpage
/auth/<provider>      OAuth start; /auth/<provider>/callback finishes
```

## Run and deploy

```sh
npm install
npx wrangler dev          # http://localhost:8787
npx wrangler deploy       # free Cloudflare account, no card
npx wrangler secret put OPENAI_API_KEY        # optional: the paid part of the gate
npx wrangler secret put GITHUB_CLIENT_ID      # and GITHUB_CLIENT_SECRET
npx wrangler secret put GOOGLE_CLIENT_ID      # MICROSOFT_ / FACEBOOK_ / INSTAGRAM_ / TWITTER_
```

Redirect URI for every provider: `https://<worker-domain>/auth/<provider>/callback`.
Providers without secrets are listed but disabled, so the site stays whole.

## Embedding on spireason.neocities.org

```html
<iframe src="https://<worker>/chat" style="width:100%;height:640px;border:0"
        title="LaeGOS Connector chat" loading="lazy"></iframe>
```

## Tabs on the site

| Tab | What it holds |
| --- | --- |
| **Home** | Online users and the chat, side by side but separate |
| **Online** | Everyone online now, 10 minutes, 1 hour, 6 hours, 24 hours, each with a History button |
| **Trusted** | People you trust who have not banned you through suspicion or violation |
| **Chat & channels** | Public rooms, private chats and channels; a channel's owner adds topics inside it |
| **Catalog** | Profiles with their hexagram, ordering, votes and reports; Verbose View reveals boring entries |
| **Links** | Registered links with summary and drawn thumbnail; Notion source, Notaku reader copy |
| **Plugins** | The two MCP endpoints, a manifest and an OpenAPI document to download |

## Pluglet for spireason.neocities.org

Paste this where the applet should stand. It stays inside 40% of the viewport height, and the
online list and the chat are two separate panes, never one mixed block:

```html
<iframe
  src="https://YOUR-SERVICE.onrender.com/embed"
  title="LaeGOS Connector"
  style="width:100%;height:40vh;min-height:280px;max-height:420px;border:1px solid #4a3a1e;border-radius:12px;background:#101a2e"
  loading="lazy" referrerpolicy="no-referrer"></iframe>
```

Inside the pluglet: the online list on the left (with a filter box), the chat on the right. The
full site is one link away in the pluglet's own header.

## Connecting an AI to it

| Provider | How | View | Edit |
| --- | --- | --- | --- |
| ChatGPT | Settings → Connectors → Add custom connector, URL `/mcp/view` | yes | with a bearer token |
| Microsoft Copilot | Copilot Studio → Tools → MCP server | yes | — |
| Claude | Settings → Connectors → Add custom connector | yes | yes |
| Any MCP client | JSON-RPC: `initialize`, `tools/list`, `tools/call` | yes | yes |

Downloaders: `/api/plugin/manifest` (what this offers, including the iframe snippet) and
`/api/plugin/openapi.json` (the HTTP API as OpenAPI 3.1, for providers that take a spec).

## Hosting on Render

`render.yaml` describes a free web service and a cron job that scans links every six hours.
Set `PUBLIC_ORIGIN` to the service URL so the manifest and OpenAPI documents carry absolute
links. Storage: the Cloudflare deployment keeps its state in Durable Objects (SQLite) on the
hosting server itself — nothing to configure. A Node host uses JSON files in `./data`, or
`DATABASE_URL` if a Postgres is given.

## Live

**https://spireasonwebsiteconnector.vercel.app** — the production deployment (Vercel, `main`).

Paste this on spireason.neocities.org, where the applet should stand:

```html
<iframe src="https://spireasonwebsiteconnector.vercel.app/embed" title="LaeGOS Connector"
  style="width:100%;height:40vh;min-height:280px;max-height:420px;border:1px solid #4a3a1e;border-radius:12px;background:#101a2e"
  loading="lazy" referrerpolicy="no-referrer"></iframe>
```

## Configuration

Every secret and variable the Worker reads, with the steps to get each token, is in
**[ENVIRONMENT.md](ENVIRONMENT.md)**. Nothing has to be set for the site, the chat, the sockets,
the presence and the MCP surfaces to work; the identity providers and the OpenAI moderation key are
what turn on sign-in and enforced violations.

## Deploying to Cloudflare Workers

This is the host that keeps the chat alive: real WebSockets, Durable Objects with SQLite,
unlimited static assets, free tier with no card.

```bash
npx wrangler login          # once, in a browser
npx wrangler deploy         # builds and uploads `src/index.js` + `public/`
npx wrangler deploy --dry-run   # check the config first, uploads nothing
```

`wrangler.toml` already binds the three Durable Objects (`Registry`, `ChatRoom`, `SpamGate`),
serves `public/` as assets and sets the non-secret variables. Add secrets in the dashboard or with
`wrangler secret put OPENAI_API_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and the same for
the other identity providers. After a deploy, `https://laegos-connector.<your-subdomain>.workers.dev`
serves the site, `/chat`, `/embed` and both MCP surfaces, with working sockets.

## Deploying to Vercel

`vercel.json` and `api/index.mjs` make the whole connector one serverless function: every route,
the static pages, both MCP surfaces and the plugin downloaders. Push, then import the repo at
vercel.com — the settings are read from `vercel.json`, so there is nothing to fill in. Set
`PUBLIC_ORIGIN` to the deployment's own URL so the manifest and OpenAPI documents carry
absolute links.

A serverless function has no disk and no shared memory between instances, so `/chat` has no
websocket there and state resets with a cold start. For the live chat, run it on Render (a
long-lived process, `render.yaml`) or on Cloudflare Workers (`wrangler.toml`).

## Crowns and defaults

- **Crown of the house** — the owner's account, found by its address `tambetvali@proton.me`.
- **Crown of the bot** — `Laegna SpiReason bot`.
- **Crown of verification** — anyone verified, by the bot, by you, or by their own address.

A crown is not a vote: no vote and no report takes it away. Only the enforced violation (the
moderation gate, or a trusted reporter) suspends it. Every user's verification is on by default;
a user can switch their own off **in their own case only** — the stored profile keeps it — and
the **Defaults** button in their profile puts every control back: verified, visible, presence
shown, chat enabled, all three axes shown, nothing hidden.
