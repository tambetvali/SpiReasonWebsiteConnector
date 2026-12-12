# LaeGOS Connector 1 — one host, four faces

Chat applet for https://spireason.neocities.org/ built as **one Cloudflare Worker**:
two MCP servers (view, edit), the profile/catalog webpage, and the iframe chat.
A single deployable unit, one free tier, no sleeping, no card.

## Why Cloudflare Workers + Durable Objects is the hoster

Checked against provider docs and free-tier trackers, December 2026:

| Need | Render Free | Vercel Hobby | Fly.io Free | **Cloudflare Workers Free** |
|---|---|---|---|---|
| Always up | sleeps after 15 min idle, ~1 min cold start | serverless, fine | yes, with card | **yes, edge isolates, no sleep** |
| WebSockets / live chat | yes | **no** long-lived sockets | yes | **yes, Hibernation API** |
| Own database | Postgres **expires after 30 days** | none | $4 cluster inside $5 | **DO SQLite, 5 GB, no expiry** |
| Static + assets | 5 GB/mo bandwidth | 100 GB, **non-commercial only** | egress paid | **unlimited static requests/bandwidth** |
| Card required | no | no | **yes** for $5 plan | **no** |
| Commercial use | ok | **banned on Hobby** | ok | ok |

Free allowances (Cloudflare docs, "Durable Objects → Pricing", last updated 2026-12-11;
"Workers → Limits", 2026-11-25):
- 100,000 Worker/DO requests per day; 13,000 GB-s DO duration per day;
- SQLite DO storage 5 GB total, 5M row reads/day, 100k row writes/day;
- 10 ms CPU per HTTP request on Free (DOs get wall-clock time, not CPU-billed);
- unlimited static asset requests; 100k KV reads/day; D1 and R2 free tiers available.
- WebSocket messages are billed at 20:1 and incoming pings are free; with
  `state.acceptWebSocket()` an idle socket costs **zero** duration.

Nothing on the free tier expires, sleeps or asks for a card. That is the "one free,
reliable, always-up, almost unlimited" hoster: **Cloudflare**. Render/Vercel stay as
fallbacks only for the static shell (Vercel Hobby is non-commercial, Render free
services sleep), never for the chat.

Upgrade path if the daily caps are ever hit: Workers Paid, $5/month minimum.

## The four faces, one Worker

```
GET  /                     webpage: catalog, profiles, visibility, link books
GET  /chat                 iframe chat container (also opens in a tab/window)
WS   /ws                   chat socket -> ChatRoom DO (hibernating WebSockets)
GET  /mcp/view  POST       MCP server, read-only (streamable HTTP)
GET  /mcp/edit  POST       MCP server, read + write (streamable HTTP)
GET  /api/*                JSON used by the webpage
POST /auth/:provider       OAuth (Google, GitHub, Microsoft, Facebook, Instagram, X)
```

State lives in three SQLite-backed Durable Objects:
- `Registry` — one instance: users, profiles, 3-bit scores, visibility, bans, link books.
- `ChatRoom` — one per room: messages, presence rings (10 min / 1 h / 6 h / 24 h).
- `SpamGate` — one instance: OpenAI moderation + strong/weak bits.

## The 3-bit positive side and its trigram

Bits, low → high: **Interesting (1)**, **Verified (2)**, **Trust (4)**. A set bit is yang
(solid), an unset bit yin (broken); the trigram is drawn bottom row = interesting, middle
= verified, top = trust — the I Ching's own binary order (☷ 000 Earth … ☰ 111 Heaven):

| bits (T V I) | trigram | image |
|---|---|---|
| 000 | ☷ Kūn | Earth |
| 001 | ☶ Gèn | Mountain |
| 010 | ☵ Kǎn | Water |
| 011 | ☴ Xùn | Wind |
| 100 | ☳ Zhèn | Thunder |
| 101 | ☲ Lí | Fire |
| 110 | ☱ Duì | Lake |
| 111 | ☰ Qián | Heaven |

From the user's second message (six bits, see README): the upper trigram holds the flag
bits, so the whole status is one King Wen hexagram.

Ordering: each bit can be sorted **larger-first** (ascending order = set users first)
or **smaller-first** (descending). The full key is trust, then verified, then
interesting — a trusted profile still outranks a merely verified one, and verification
outranks interest. All three can be selected in list filters; each of the three also
has a visibility switch (whether the user's score on that axis is shown statistically).

Scores are not taken universally: an incoming score counts through the trust,
interest and verification of the person who gave it (weighted sum), so a stranger's
vote moves nothing and a trusted friend's vote moves a lot. "Laegna SpiReason bot" is
universally verified and its votes are marked **suggested**; a user can drop the bot's
verification in their own case (then their trust tables are their own) and may also
give the bot interest and trust.

## Bits and the spam gate

- **Strong bits** (hard): `violation` — set by OpenAI moderation or by any trusted
  moderator. Always enforced, red badge, cannot be hidden by the bot's own trust.
- **Weak bits** (soft): `not_interesting`, `boring` — spread by the bot and by users.
- Precedence: a user's own rating wins; else the ratings of users they trust; else the
  bot's. Violations override everything.

## Anonymous presence

Presence is shown as four rings: active now, last 10 minutes, last 1 hour, last 6 hours,
last 24 hours. A logged-in user can hide it or ban a viewer. An anonymous visitor is
asked once whether presence may be displayed; "Yes" is cached in `localStorage` with a
TTL and re-asked after pruning.

## MCP surfaces

`/mcp/view` — tools: `list_users`, `get_user`, `list_rooms`, `read_messages`,
`presence`. No login needed (read-only tool surface, same as any MCP endpoint).

`/mcp/edit` — everything view does, plus `set_status`, `set_bits`, `set_visibility`,
`post_message` (only when chat is enabled for that identity). Edit requires a bearer
token; OAuth providers appear in the connector's auth list.

## Auth providers

Google, GitHub, Microsoft, Facebook, Instagram, X — OAuth 2.0 authorization-code flow
with PKCE, provider registry in `src/auth.js`; a provider without configured secrets is
listed but disabled, so the site stays whole while keys are added.

## Link books

A link book = title, icon, banner, introduction, chapters (each with intro, links with
auto previews, conclusion) and a conclusion. Stored in `Registry`, rendered by the
webpage, readable through `/mcp/view`.

## File map

```
src/index.js      router + static assets + WebSocket upgrade
src/registry.js   Registry DO: users, profiles, bits, visibility, link books
src/chat.js       ChatRoom DO: messages, presence rings, hibernating sockets
src/spam.js       SpamGate DO: moderation, strong/weak bits
src/mcp.js        MCP JSON-RPC (view + edit) over streamable HTTP
src/auth.js       OAuth provider registry and flow
src/bits.js       trigram / element / ordering logic
public/index.html webpage shell (catalog, profile editor, link books)
public/chat.html  iframe chat container
wrangler.toml     one Worker, three DO namespaces, no paid features
```
