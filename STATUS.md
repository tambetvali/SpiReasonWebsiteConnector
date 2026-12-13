# Status report — LaeGOS Connector 1

*Last updated: this report covers everything done through commit `a2d542c` on
`tambetvali/SpiReasonWebsiteConnector`.*

Two kinds of line: **CLOSED** means the fix is in the code and published; **OPEN** means it is
written down but still needs something — usually a deploy by you, a key, or a decision.

---

## 1. Where the project stands

| Piece | State |
| --- | --- |
| Cloudflare Worker `spireasonwebsiteconnector` | live, serving an **older** build — every commit after the deploy you did is waiting for you |
| Repository | `tambetvali/SpiReasonWebsiteConnector`, branch `main`, latest `a2d542c` |
| Tests | **63 pass, 0 fail** (`node --test "tests/*.test.js"`) |
| Store | Durable Objects (SQLite): Registry, ChatRoom, SpamGate — nothing to configure |
| Sign-in | one e-mail letter; providers off behind `CONNECTORS` |
| Moderation | off until `HF_TOKEN` or `OPENAI_API_KEY` is set |

---

## 2. Fixed and closed

### The four faces and the host

- **CLOSED** — one free, always-up hoster chosen: Cloudflare Workers + Durable Objects. Render's free
  tier sleeps after 15 minutes and its Postgres expires; Vercel Hobby forbids commercial use and has no
  long-lived sockets; Fly.io wants a card. Reasoning kept in `DESIGN.md`.
- **CLOSED** — one Worker, four faces: `/mcp/view` (read), `/mcp/edit` (write), the site, the chat.
  Plugins named **ChatViewPlug** and **ChatEditPlug**, shown as plugin cards with a seal and one plain
  sentence, not as commands.
- **CLOSED** — MongoDB removed entirely (suspected of being the interface problem); state is the
  hosting server's own. `mongodb` dependency dropped.
- **CLOSED** — `wrangler.toml` name was `laegos-connector`, which would have created a *second* Worker;
  it is `spireasonwebsiteconnector` now, with `PUBLIC_ORIGIN` in `[vars]`.
- **CLOSED** — SPA fallback removed so a missing path is a real 404.

### The six bits

- **CLOSED** — 6-bit status: Interesting 1, Verified 2, Trust 4 (lower trigram), Boring 8,
  Suspicious 16, Violation 32 (upper). Two trigrams, King Wen hexagram, element named.
- **CLOSED** — sorting is **one** choice (in order / by significance) and filtering is **one** choice
  (everything / no boring or suspicious / no violations). Trust, interest and verification only *order*
  significance — they are not separate sort options.
- **CLOSED** — violation enforcement: kick first, then the gate; boring and suspicious always hideable.

### Signing in

- **CLOSED** — one form: address, password, *Sign in*, and one line beneath that says exactly one
  thing (nothing / red format error / a real link "Send the sign-in letter by e-mail" / "Open the
  letter we sent to …").
- **CLOSED** — no "register new user", no "forgot password", no code form, no devLink, no printed
  temporary password. One letter for everybody, same subject and words, so registration is never
  revealed.
- **CLOSED** — sign-in links live in the Registry (survive restarts and redeploys), one use, 30 min.
- **CLOSED** — `RESEND_API_KEY` is a dashboard Secret; the repo never holds it. `ENVIRONMENT.md`
  documents the exact steps.
- **CLOSED** — Resend click/open tracking disabled, so the mailed link is exactly the link written
  (this fixed the `resend-clicks.com` wrapping).
- **CLOSED** — `registryFetch` builds a real `Request`: the live `error code: 1101` is gone.
- **CLOSED** — the page never mails or links from a stand-in (`LOCAL_HOST`), and never offers a
  `127.0.0.1` link.
- **CLOSED** — "Signed in." while the sign-in boxes were still up: the literal words are gone and
  **one switch** (`paintSignedIn`) moves the panel and the composer, so the two can never both show.
- **CLOSED** — "Signing in…" hanging: the signed-in state is now read from the session cookie **before
  the first paint**, and `/api/whoami` has a one-second ceiling with a cookie-only fallback. A session
  that the chat refuses shows one line and *Sign out and start again*.
- **CLOSED** — two switches and one report: `EMAIL_LOGIN`, `CONNECTORS`; `/api/config` answers with the
  truth for the page, the manual and the code.

### The chat

- **CLOSED** — the message box is a real `<textarea>`: grows to six lines then scrolls, Enter sends,
  Shift+Enter starts a line, it measures itself on load and on resize, and it is sticky to the bottom.
- **CLOSED** — one tool row (B, I, `{ }`, ☺, 📎); the emoji panel floats, inserts at the caret, closes
  on an outside click. It used to take three rows and push the layout around.
- **CLOSED** — markdown for everyone: `**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, links, line
  breaks. The text is escaped first, so a message can never inject an element.
- **CLOSED** — full UTF-8, emoji and all.
- **CLOSED** — a picture per message, at most 256 KB: small thumbnail beside long text, large beside a
  short sentence, click for the full picture. Stored as bytes in the room, never a link.
- **CLOSED** — @username: a unique handle per account, a search dropdown in the composer (Enter/Tab
  accepts, arrows move, Esc leaves), notifications kept per person per message, a 🔔 in the header that
  jumps to the message.
- **CLOSED** — the home chat shows **a few messages from each person** (newest 3), with a header switch
  to *everything*.
- **CLOSED** — "nobody online" while the visitor was online: the guess scored a signed-in visitor by
  their display name, and a fresh session has none. People, guesses and bots are now three disjoint
  counts that add up and include you.
- **CLOSED** — three profile counts (interest, trust, verified) for people here who can talk, on one
  line with the word under each number, in the chat header and in the Neocities dropdown.
- **CLOSED** — F11 and a ⛶ button for real full screen, Esc to leave, a YouTube-style flash; a browser
  that refuses says "F11 works" instead of doing nothing.
- **CLOSED** — "Destroy my history": messages, name, picture and votes, after one confirmation.
- **CLOSED** — `/chat` is a real route, so `spireason.neocities.org/chat` serves the full interface.
- **CLOSED** — archive: chats older than 24 hours go to the archive, chunks of 50 per room per day.
- **CLOSED** — the iframe on Neocities renders intermittently (black/empty box): the frame now carries
  its own sizing and a `loading="lazy"` snippet is documented. **Still OPEN** if the Neocities page
  keeps its old fixed height — see 3.

### The site and the button

- **CLOSED** — the site is wide: chat first in a `1fr` column beside a 320 px "Who is here", page max
  1600 px, frame 660 px tall / min 460 / max 78vh.
- **CLOSED** — the online strip scrolls sideways and names **only registered users**; anonymous
  visitors are counted, never named.
- **CLOSED** — the Neocities 👤💬 button: one self-contained block in `NEOCITIES.md` — the link, the ▾
  tick, the dropdown (Chatbox, User tambetvali Profile / Links), the three counts, and the anchor
  `#chat` with `scroll-margin-top: 64px`.
- **CLOSED** — the counts behind that button: after your last message, after the last one you saw, the
  last 10 minutes and the last 5 (the red "new"). Kept in the browser *and* on the server.

### Documentation

- **CLOSED** — `ENVIRONMENT.md` (every outside dependency in one table, each chapter complete on its
  own), `LOGIN.md` (why the login is what it is), `DESIGN.md`, `ECOSYSTEM.md`, `NEOCITIES.md`, and
  "For a developer joining later" in `README.md` (which file owns what, the five rules a change keeps).

---

## 3. Open

| # | What | Why it is open | What closes it |
| --- | --- | --- | --- |
| 1 | **The deploy** | Every commit from `6cb8fec` on is published but the live Worker still serves an older page | Cloudflare dashboard → Workers → `spireasonwebsiteconnector` → Deployments → newest commit |
| 2 | **Sign-in letters to strangers** | Resend's test sender only mails the Resend account's own address | verify a domain in Resend and set `MAIL_FROM` |
| 3 | **The Neocities iframe** | the old snippet on the page may still have a fixed height; the new one is in `README.md` | replace the snippet on Neocities |
| 4 | **Moderation** | `HF_TOKEN` / `OPENAI_API_KEY` are not set, so only the local rules run and an anonymous message is judged once, not twice | add one of the two keys (chapter 2 or 4 of `ENVIRONMENT.md`) |
| 5 | **Provider logins** | all six are switched off: GitHub rejects the redirect, X is paid-only, Google wants a phone, and a framed round trip is unusable | a decision to re-enable, plus keys and `CONNECTORS` |
| 6 | **A clip you mentioned** | nothing was attached to the chat, so there was nothing to look at | attach it with the + button |
| 7 | **Handle editing** | handles are made from the address automatically; the name row does not offer to change one yet | a small addition to the name row (`/api/handle/save` already exists) |
| 8 | **HF training pipeline** | `scripts/build_dataset.js` and `scripts/train_hf.py` were planned, not written | decide whether training is still wanted |
| 9 | **Trigram beside names** | the online strip names people but does not draw their three-bit trigram | a small addition to `renderPresence` |

---

## 3a. Claude's patch — applied, and where each piece sits

The report itself is in **`docs/CLAUDE-REPORT.md`** (unchanged, as written). The patch
(`chat-cycle.patch`) was applied **by hand, hunk by hunk**, because the repository had moved on since
the base it was cut from. This is the map: what changed, and what points at what.

| Claude's finding | Where it lives now | What it points at |
| --- | --- | --- |
| 1. `rpc()` handed a look-alike to a stub | `src/index.js` → `rpc()` and the new `gateRequest()` | every `reg()` and `chatApi()` call, and both gate calls (`/check`, `/budget`) |
| 2. `repaintLog()` / `showAll` undefined | **new file** `public/chat-ui.js` | loaded by `src/index.js` on the `/chat` route (`<script src="/chat-ui.js?v=3">`), so `chat.html` needs no edit |
| 3. History answer shape | already answered in `chat.html` (reads the list); `chat-ui.js` takes the same list | the socket's `hello` and `/api/chat/history` |
| 4. Name | `src/index.js` → `/api/name` writes the registry (`/upsert`) then tells the room; `/api/whoami` no longer puts the provider's name over the chosen one | `src/registry.js` (`display`), `src/chat.js` (`/name`, presence `display`) |
| 5. Pictures | `src/chat.js` → `saveThumb()` returns whether it kept the bytes, `/post` passes `image`/`handles` on the socket path, avatar limit 24 KB → **256 KB**; `src/index.js` → `pictureResponse()` decodes base64 or passes bytes | `/api/chat/thumb` (query or body `id`), `/api/icon` |
| 6. Spoofing | `src/index.js` → `/api/name`, `/api/icon/save`, `/api/chat/post` require the **session**, not `body.viewer`/`author` | `src/auth.js` session cookie |
| 7. Frames | `src/index.js` → the default export is now a wrapper: a `laegos_session` cookie leaves as `SameSite=None; Secure` | `src/auth.js` (which sets it), the Neocities iframe |
| 8. @mentions by handle | `src/index.js` → `/api/mentions`, `/api/mentions/seen` resolve the handle from the profile | `src/chat.js` (`/mentions`, the `mention` table) |
| 9. The gate on HTTP posts | `src/index.js` → `/api/chat/post` runs `/kick`, then the gate's `/check`, and carries the flag | `src/spam.js` |

**What is still open from Claude's list** (added to section 3): the session cookie is unsigned
base64 JSON — anyone can forge one, so an `HMAC` secret is the highest-priority change; `slug()` in
`registry.js` is used by `/handle`, which Claude's `claimHandle()` now bypasses; and short links
(`/s/<ending>`) are only a plan.

## 4. Rules the work keeps

1. **One source of truth per fact.** Which ways in are on is `configReport()`; what a message carries
   is `src/bits.js`; where the data lives is the Durable Object.
2. **The page never invents an answer.** No link, code or temporary password when a letter cannot leave.
3. **One id, one element.** A duplicate id once made the composer unfillable.
4. **Both hosts, one shape.** A call between objects is a real `Request`; the Node stand-in accepts it.
5. **Nothing irreversible without a confirmation.**
6. **No clutter.** One sort choice, one filter choice, no option a person cannot numerically evaluate.

---

## 5. How to check any of this yourself

```
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/health      → {"ok":true}
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/config      → the login system, as it is
https://spireasonwebsiteconnector.tambetvali.workers.dev/api/whoami      → who this browser is
POST …/api/chat/profiles {"room":"lobby"}                                → the three counts
```
