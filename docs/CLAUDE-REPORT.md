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
