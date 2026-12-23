# Claude's report — the chat cycle (December 2026)

## Root causes found (not the symptoms)
1. **`rpc()` in `src/index.js` handed Durable Objects a look-alike object, not a `Request`.** On Cloudflare a stub's `fetch()` rejects it, so every call from the page to the room or registry failed: name, picture, post, history, presence. Only `mail.js` had been fixed. Now `rpc()` and the spam-gate calls build real Requests.
2. **`chat.html` calls `repaintLog()` and reads `showAll`, neither defined anywhere** — the socket handler threw, so no message was ever drawn. Defined in `public/chat-ui.js`.
3. **History answer shape:** the room returns a list, the page read `.messages`/`.history` of it, so it was always empty. Fixed.
4. **Name:** `/api/name` only touched the presence row, and every presence poll overwrote it with the registry's. Now the registry holds the name (`/upsert`), whoami no longer overwrites it with the provider's, and presence names never fall back to the e-mail address.
5. **Pictures:** the room stored base64 text and served it as the image (broken image); `/post` ignored `image` and `handles`; `/api/chat/thumb` read `?id=` from an always-empty body. All fixed. Avatar limit raised 24 KB → 256 KB.
6. **Spoofing:** `/api/name`, `/api/icon/save`, `/api/chat/post` trusted `body.viewer/author`. They now require the session.
7. **Frames:** the session cookie was `SameSite=Lax`, so inside the Neocities iframe it is never kept. A wrapper makes it `SameSite=None; Secure`; the chat offers "allow it for this frame" (Storage Access API) and "open in its own window".
8. **@mentions** were queried by e-mail but stored by handle; now by handle. `/api/handle` no longer depends on the undefined `slug()` in `registry.js` (still to remove there).
9. The chat gate was never run on HTTP posts; it is now.

## Message layout (public/chat-ui.js)
Short text: larger letters, large avatar, large picture. Long text: small letters, small avatar and picture, folded after ~3 lines with *read more / show less*. Links show host + short readable ending; `[label](url)` is supported.

## Open / planned
- **Session cookie is unsigned base64 JSON — anyone can forge one.** Needs an HMAC secret (a configuration change, so not done). Highest priority.
- Fold `chat-ui.js` into `chat.html`; remove `slug` use in `registry.js`.
- Short-link service ("tinyurl with manual ending"): plan a `/s/<ending>` route backed by the Registry.
- Moderation keys, domain for letters, provider logins: unchanged.


---

# Iteration 2 — six scores, two tabs, priority (task: `user/Task2Claude.md`)

## Why work moves in small steps
The first build (AbacusAI) used its 2000 credits: roughly the first half made the system, the second half could
not find or fix even plain bugs. Reading the code explains it: calls between parts had two shapes, functions were
called that nobody defined, and the "closed" list in `STATUS.md` was never checked against the running page.
A project that size outgrows one model's working window. So each step here is small, ends with tests, and a
browser run of the real page against a mocked API (`/tmp`-style harness: Playwright + route interception).
Continue the same way: one change, one check, one note in this file.

## What is in
- **Bug "I do not see others' messages":** the page leaned on the WebSocket alone, and history was polled only
  when the socket was down. Now `/api/chat/feed` is fetched every 4 s whatever the socket does; the socket only
  makes it quicker. Own posts appear at once and are replaced by the stored copy.
- **Order, not filter:** the feed carries every message twice, in calendar order and in priority order.
  Only a *removed* message (malicious, below) leaves.
- **Two tabs:** *Now* (left: calendar order, a few from each person; right: priority order) and *Whole conversation*
  (calendar order, everything in the last 24 h).
- **Avatars:** a letter badge in the colour of the name until a picture exists or loads; the picture replaces it.
- **Six scores (`src/scores.js`, tested in `tests/scores.test.js`):** axes Verified, Trusted, Interesting (upper
  trigram) and Boring, Suspected, Malicious (lower). A vote weighs by role in steps of four (user 1, power 4,
  administrator / owner / metabot 16; a verified or trusted user 2). Level of an axis = log4(1 + weight sum).
  Internal measure = positives minus negatives, clamped to [-2, 2]. Display: straight line ×5 up to ±1 (±5), then
  `5 + 5·(4^(|m|-1) − 1)/3` up to ±10. Symmetric; ±5 and ±10 are reached only with 4× more weight each step.
- **Three views, three colours:** common (blue), yours (orange, your own votes), enforced (red, six bits set only by
  administrators, the owner or the metabot). Click the three numbers beside a message to see all six of each.
- **Awards / Reports** buttons after each message, each for the *post* or the *person*. On your own message the
  group is called **Ambition**; the composer has an *Ambition* box to set bits before posting. Ambition nudges
  priority a little and never counts in the common score.
- **Malicious removes:** set by an administrator, the owner or the metabot, or when the crowd's weight reaches level 2
  (≥ 15), the message disappears for ordinary users. Administrators and the owner still see it, marked.
- **Roles:** owner = `tambetvali@proton.me` or the first address in the optional variable `POWER_USERS`; the rest of
  that list are power users; only the owner sets administrators; an administrator or power user can *Set as power
  user* once others have given the person both Verified and Trusted (Interesting does not count). Roles are kept in the room.
- **Metabot:** `POST /api/metabot/vote` with header `x-metabot-key` = optional variable `METABOT_KEY` sets any of the six
  bits as the enforcer. Not used until the key exists.

New optional environment variables (nothing changes while they are unset): `POWER_USERS`, `METABOT_KEY`.

## Next steps (in order)
1. Verify on the live Worker: two accounts, post, see each other, vote, remove.
2. The metabot's priority announcements: at most two pinned for a limited time, ~50 px, the rest folded to a link;
   the same bot detecting such messages posted by users.
3. Administrator-AI review: show an enforced message to chosen users with context, lift a user ban but keep a post
   ban, ask for a rephrase. Needs a design talk (examples from other systems) before code.
4. Personal view that learns: balance a person's list of trusted people against the system's as they rate more.
5. `votesByTarget()` reads the whole vote table; index it by target when the table grows beyond ~20 000 rows.
6. Fold `chat-ui.js` into `chat.html`; delete the unreachable `/handle` and `slug` in `registry.js`.
7. Still the highest risk: the session cookie is unsigned (see above).


---

# Iteration 3 — it must simply chat

## Done
- **No enforced filters at the first view.** The window / sort / filter selectors and the "a few from each" button are gone.
  The feed asks for 30 days; the Realtime column shows every message in time order. Only a message that an administrator,
  the owner or the metabot has set *malicious* (or that the crowd pushed to level 2) leaves, and those users still see it.
- **Tabs:** *Selection* first (left: Realtime, in time; right: Significant, **the most significant at the bottom**), *Realtime*
  second (the whole conversation, filling the space).
- **"x" on highlighted messages** (unread, score ≥ 1): marks read, removes the highlight, and the message **stays in its
  place** in the priority order. Read marks live in the browser (`laegos.read`).
- **Sign out** button and a **status** menu (Active / Visible / Invisible). Invisible sets `presenceVisible` off on the server.
  Active vs Visible differ only in the page for now (Visible = listed, no activity ping): to be settled.
- **Name and picture stay.** Saved in the registry and, as a second copy, in the browser; if the server comes back without
  the name, the page says it again once. The whoami ceiling went from 1 s to 2.5 s: a cold start inside 1 s used to make the
  name look lost.
- **Username** (unique, changeable, shown as @name): `/api/username`, 409 when taken. Names and usernames are resolved at
  read time (20 s cache), so a change appears on every message of that person.
- Logged in on all three faces: one cookie, `SameSite=None; Secure`, on the Worker's own origin, so Neocities `/` and
  `/chat/` (both iframes of the Worker) and the Worker page share it, subject to the browser's third-party-cookie rules
  (see "allow it for this frame").

## Planned, not built (needs its own step each)
1. **Rooms.** A room is `username/name`; a username is needed to create one; the owner removes it; anyone may create a room
   not their own with a free topic and icon editable by all. Main chat gets tabs for the rooms opened; rooms are linkable
   (`/chat?room=user/name`). Private chats: invite by username; when open they take the place of the Selection screen as tabs.
   Storage: a `room` table (id, owner, topic, icon, private, members) in the room object; messages already carry `room`.
2. **Room wiki by AI:** a `wiki` row per room (subtopic, links, notes) written by the AI through an authenticated endpoint
   like the metabot's.
3. **Metabot** closes private chats that contain threats and reports to administrators (an incident table).
4. **E-mail addresses typed in the main room** are stored, and shown unmasked only to the writer's Interesting, Trusted or
   Verified people; everyone else sees them masked. Needs a per-viewer pass in the feed.
5. The earlier list: pinned metabot notices (max two, ~50 px), administrator-AI review, personal balancing, vote index.


---

# Iteration 4 — why the chat was "gone" in a frame

## Root cause found
**Cloudflare serves `/chat` straight from the asset `chat.html` before the Worker runs**, so the route that was meant to
add `chat-ui.js` never ran on the live site: none of the interface work of iterations 1–3 (feed, tabs, avatars, name,
picture, sign-out) was ever loaded there. Found by running the real Worker under `wrangler dev` and requesting `/chat`.
`chat.html` now carries its own script tags (`chat-boot.js` in the head, `chat-ui.js` at the end).

## Also fixed
- **Login shared and remembered:** the session also travels as a token (`x-laegos-session`), kept in the browser and
  offered by the page holding the frame (see `NEOCITIES.md`, "Shared login"). Works where the cookie is refused.
  `/api/whoami` returns the token; sign-out clears it everywhere.
- **Name before picture:** a picture over 256 KB no longer stops the name (or username) from being saved.
- **Messages for signed-out visitors:** the feed is public; checked as a visitor with no session.
- **Presence:** the "show me to other users" box is gone. Anonymous visitors count as **maybe robots** until the page sees a
  person without asking for a click (a real pointer/key/touch/scroll event, an empty hidden field, no `webdriver`), then it
  tells the room (`{type:"human"}`) and they count as people. Signed-in users are shown by their status menu.
- Parts of the first-round fixes had not survived the merge into `index.js` (handle claiming, mentions by handle, no
  e-mail in presence names, `/api/handle`); restored.

## Check on the live site
Open `/chat` once with Ctrl+F5, then the Neocities pages with the new snippet. Sign in, refresh, post from a second browser.


---

# Iteration 5 — negative ambition, the pick of the day, information messages

- **Negative ambition.** On your own message the *Ambition* panel now offers all six bits, so Boring, Suspected and
  Malicious can be set by the author (the composer box already did). Ambition never counts in the common score; it only
  nudges priority (a quarter point per positive, minus a quarter per negative).
- **Pick of the day** (`★`). Each signed-in reader has one pick per day, on somebody else's message; picking another
  moves it, pressing again clears it. A pick is its own kind of interest: it lifts the message in priority
  (0.75 per pick, at most 3) and makes it highlighted until read. Table `daypick`, route `POST /api/chat/pick`.
- **Information messages.** A message whose author calls it Boring *and not Interesting* is information, not a
  contribution (a background check, a confirmed link, the result of a short diff showing that a repo was updated).
  It is not reported and not lifted: it takes the lowest tier, and inside the tier it keeps its place in time, so it sits at
  the top of the Significant column (the end people reach by scrolling up), in time order, and in time order in Realtime.
  It is drawn small, folded, marked `info`, never highlighted. A person's bot posts with the person's session and
  `ambition: ["boring"]`. `rank()` and `isInfo()` are in `src/scores.js` and tested.
- **"Advertisement mode"** is read here as the priority view; if something else is meant (a separate display mode for
  announcements), say so and it gets its own step.


---

# Iteration 6 — design, no flutter, the name

- **Text no longer runs under a picture.** The avatar sits in a box of fixed size (64 / 36 / 22 px) that exists whether
  the picture has loaded or not; the picture covers a coloured letter instead of replacing it.
- **Three sizes of message.** *Poster*: one to four words, at most 40 characters, one line: 26–50 px bold, with a 64 px
  avatar and a picture as large as the large one before. *Short*: a sentence, 15 px, 36 px avatar. *Long*: 12 px, 22 px
  avatar, folded behind *read more*.
- **No flutter.** Each column keeps its message nodes (keyed by message id): a node is rebuilt only when what it shows has
  changed and moved only when it is out of place; scroll position is kept unless you are at the bottom. Measured in a
  browser: 0 DOM changes and 0 rebuilds in 10 s of polling with unchanged data (it was a full rebuild every 4 s).
- **The name.** Root cause of "you / Anonymous until I set it again": the first sign-in answer can come from a cold start
  without the profile, and the page never asked again. The server now asks the registry once more before answering
  without a name; the page heals it (browser copy at once, server again up to 12 times), fills the name box, the
  header and the composer. Checked against the real Worker in a browser: header "Anna", box "Anna", still signed in after reload.
- **Picture.** A file over 256 KB is refused the moment it is chosen; a valid one shows on the picture button at once and is
  saved; the saved picture loads into the button on entry.


---

# Iteration 7 — the three heights (from `user/Spireason Website Views.md`)

First alpha reached: the chat is usable; the other tabs of the site are as they were.

## Done
- **Chat in three heights**, chosen with ▁ ▃ █ in the chat's tab bar and remembered (`laegos.size`):
  *low* (the last lines only, one column, composer kept), *standard* (about 60 % of the screen), *long* (300 vh, the whole
  conversation to scroll). The chat tells the page holding the frame (`postMessage {laegos:"size"}`), which sets the frame's
  height; the updated block is in `NEOCITIES.md` ("Shared login", now also "three heights") and `docs/neocities-snippet.html`.
  Checked with a parent page and a real frame: 480 → 240 → 2400 px and the choice survives a reload.

## The views document, item by item
| Item | State |
| --- | --- |
| 👤💬 scrolls smoothly so the chat is fully visible at the top | in the Neocities block since the first version (`#chat`, `scroll-margin-top`) |
| ▾ menu: scroll to chat, go to profile, three numbers | in the block; the three numbers are now *people / maybe robots / bots* (humans = a visitor the page proved to be a person) |
| badge on the button: unanswered, red within 5 min, yellow after the last view | in the block (counts kept in the browser and on the server) |
| Chat in three tabs of height | **done now**, see above |
| Profile button leads to the actualized.org-based profile page | unchanged, as the document says |

## Next
Decide what "unanswered" means once rooms exist; the badge should count mentions and replies first.


---

# Iteration 8 — the layout of the guidelines

See `docs/PLAN-FROM-USER-DOCUMENTS.md` for the table of what the two user documents ask and what is done. Measured in a browser:
one scroll container; the input line stays visible when scrolled to the top; columns bottom-aligned; on a 390 px screen only
the AD column shows; the name row is closed until the name is clicked, then holds the current name.
Obsolete files: none were moved in this step.


---

# Iteration 9 — audiences (Stage B, first half)

See `docs/PLAN-FROM-USER-DOCUMENTS.md`, Stage B. New files: `src/audience.js`, `tests/audience.test.js` (77 tests in all).
The `messages` table gains a nullable `audience` column (added on start, old rows stay public). No files to delete.


---

# Iteration 10 — rooms

- **Rooms.** `lobby` always exists. A plain name (`chess`) is an *open* room: anyone signed in creates it and sets its topic.
  `username/name` belongs to that user, which needs a username and must be the caller's own: only the owner (or an
  administrator) sets its topic or removes it; removing deletes its messages and pictures. Posting to a room that does not exist
  is refused. Routes `/api/rooms`, `/api/room/create|topic|delete`; table `room` in the room object. Checked on the real Worker
  with two users: prefix not yours → 403, topic of someone's room → 403, delete by a non-owner → 403, owner deletes → ok.
- **Room menu** in the tab bar, a topic line, *Edit topic*, *Remove room*, *Copy link* (`/chat?room=name`, linkable); switching
  keeps the page, closes and reopens the socket and clears the lists. A private chat is a room whose messages carry
  `&whisper`; invitations by username and a screen of one's own rooms come with the left pane (Stage B, item 6).
- The numbers behind the 👤💬 button no longer count whispers.
- **Bug found while testing (old):** the spam gate threw whenever a local rule fired (`verdict.reasons` undefined in
  `src/spam.js apply()`), so those messages were never judged or flagged. Fixed.
- Still open: moderation access to whispers only for reported messages; AI-kept room wiki; the metabot closing threatening
  private chats; the left pane.


---

# Iteration 11 — the side pane, names, advertised rooms

## What was wrong
The "+ New room" entry was a choice inside a menu; in the page it never opened a form for some people. It is gone: **Custom room…** is a
button in the side pane, asks for a name, opens the room (free names are created on the spot) and switches to it.

## Done
- **Side pane** inside the same scroller as the conversation (one scrollbar for everything), bottom-aligned: *Channels* (least
  important at the top, official rooms at the bottom, the busier of two equals lower), *Custom room…*, *People* (you first, then
  registered users, the anonymous behind *See others*; the old strip above is hidden), and at the bottom the button that opens
  and closes the pane: « Hide channels and users when open, » with hover text when collapsed. State is remembered; closed by default on phones.
- **Official rooms** (`src/rooms.js`): `lobby` is shown as **Coffee**; `laegna` Laegna Coffee, `spireason` Coffee SpiReason,
  `cosmos` Coffee Cosmos; gatherings `ai`, `science`, `spirituality`, `classic` (Classic Cosmos Gathering); `metacosmos` Metacosmos.
  *My reading to confirm:* which Gathering is the "atheist" twin of which Coffee is not stated, so the three Coffees and the four
  Gatherings are simply listed; the pairing and the rule "users who turn both on get Metacosmos as the common room" are not built.
  `metacosmos/laegna` means `laegna` (same for the others); any other `metacosmos/x` is a room of its own.
- **Reserved names** (usernames *and* rooms): the official names, `coffee`, `gathering`, roles (`admin`, `moderator`, `metabot`,
  `system`…) and a few words (`laegos`, `chat`, `api`, `all`…); only the owner may take them. Add the list from the user folder to
  `RESERVED` in `src/rooms.js` when it is settled.
- **Who opens what:** `name` free → anyone opens it (open room, nobody owns it); `yourhandle` and `yourhandle/x` → yours;
  `otherhandle` and `otherhandle/x` → their estate: you may enter an existing room, only they open new ones; reserved prefix →
  only a moderator; `metacosmos/x` → open. Verified on the real Worker with three users.
- **Advertised rooms:** a room's AD column also receives messages from the rooms it advertises (default: Metacosmos advertises
  the four central rooms, the Coffees advertise Metacosmos), only *interesting* ones (picked, scored above zero, or marked
  interesting by their author), one per author, four at a time, turning over every three hours. They never enter the CE column.
  Per-room lists are stored (`room.ads`); an editor for them is not built.
- Bug found: a new test file had overwritten the existing `tests/rooms.test.js`; restored, mine is `tests/roomnames.test.js` (80 tests).

## Planned, from your message (not built)
1. **Popularity and personal rooms list:** rooms several users keep chatting in appear first to those users, then to people who trust
   or resemble them; for a reader with no flags the general basin (administrator bot, automatic and common bits) decides.
2. **Rotation as a time fractal:** inside a period show a few messages from many people; over longer periods rotate which ones;
   a person who marked one message gets it longer, one who marked many shares the time, one who marked one joke out of many
   rotates. The present 3-hour, one-per-author, four-slot rotation is its first, plain form.
3. **Moderation of abandoned open rooms** (hijack risk): an open room with no active people reverts to free; claiming needs a topic.
4. Asking users to rename if they want rooms in their own name where it collides with a topic.
