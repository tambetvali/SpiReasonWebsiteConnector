# Plan drawn from `user/AmbitionsAndRights.md` and `user/ChatIdea.md`

Order follows the stages of ChatIdea.md §10.8. A feature moves when its value, confidence and dependencies justify it.

## Done (Stage A, local conversation)
| From the documents | State |
| --- | --- |
| Tabs **CE / AD** (BC left, AD right) and **BCE** (chronological only), headings BC and AD | done |
| One scroll for both columns, bottom-aligned, starting at the end; *Show more* at the head of each column | done |
| Input line fixed at the bottom; notes, name row, tools scroll away behind it | done (one scroller holds conversation, notes and input line) |
| Name/username row opens on a click at the name or picture, closes after saving | done; the confirmation code for identity changes is planned (Stage B) |
| Presence strip: you first, registered next, anonymous collapsed behind *See others* | done; five time rings per ChatIdea §3 are partly there (counts), the ordering by participation is planned |
| Mobile: first tab shows only AD; counts and strip hidden on narrow screens | done |
| Frame note: *Open Website*, *Open Website Full Chat*, *Allow sign-in here* | done |
| The six lines: 6 Verified, 5 Trust, 4 Interesting, 3 Boring, 2 Suspected, 1 Adult (self) / Malicious (others) | done: the last line reads **Adult** on your own messages and is a label, not a penalty |
| Boring moves a message to the top of the AD column in time order (information) | done (iteration 5) |
| One interesting message a day | done (pick of the day, iteration 5) |
| Ochre `#8F6700` for the "yellow" counters | variable `--ochre` defined; the Neocities button block uses its own colours: apply there when it is next edited |

## Stage B — structured interaction
Done in iteration 9:
- **Audience policy on the server** (`src/audience.js`, tested): `@name&whisper` (also `@a&whisper @b&whisper`, `@a@b&whisper`),
  `@name&avoid`, bare `&whisper` in a personal channel `owner/...`. Directives count only at the beginning or end of the text;
  a plain `@name` stays a mention (notification) and a whisper also notifies its recipients. The room filters the feed, the
  old history route, the open socket (a whisper is never broadcast, the others receive a "poke") and the picture route.
  Checked on the real Worker: author and recipient see a whisper, another user and a visitor do not; the avoided user does not
  see an `&avoid` message.
- **Composer:** a line says who will see the message before it is sent; leading tags carry over into the next draft until removed.
- **Identity edits:** changing an existing name or username asks for a three-digit code that must be read and typed.
- **Return to latest:** an arrow after about half a page upwards, smooth scroll to the end.
Still to do in Stage B:
1. Personal channel `<username>/`: owner sees what was sent to them, a visitor sees their own correspondence with the owner
   (the audience rule for `&whisper` already knows the owner; the channel view and navigation are missing).
2. Moderator access to whispers only for reported messages, with a record (no report system yet, so admins do not see whispers).
3. `since` counts still include whispers (numbers only, no text).
4. Option to disable pasting into the confirmation code; message edits as a separate operation.
5. Reading position kept by an anchor message when content above changes.
6. Left pane (channels and users): collapsible, default open on wide screens and both Neocities faces, a tab on phones.

## Stage C — reusable Connector
Project names, channels and colours move to `themes/spireason`, `profile/spireason`, `schemas/spireason/*`. Rule: first working
behaviour, then extraction. **Every move comes with a list of files to delete**, or old and new will both run.

## Stage D — verifiable links (from the Google AI appendix and §10.4)
Record `original_uri`, `canonical_uri` (GitHub/GitLab raw URL rewritten to the full commit SHA), `content_sha256`, `mime_type`,
`byte_size`, `moderated_at`, `cached_summary`. Reject symlinks, submodules, release assets and tag/branch URLs unless proxied.
Neocities and the open web are location-addressed: only a server-side fetch + hash + cached copy (or a client-side hash check)
helps there. Moderation belongs to an observed version; a changed hash means revalidate, not punish.

## Stage E–F — rings and intelligent selection
Discovery, reference, integration as separate permissions; Metacosmos > Cosmos (Laegna, SpiReason) and Classic (AI, …);
one canonical message with aggregation, never copies. The AD formula of §4 is adopted as the target:
`AD = w1·personal_interest + w2·trusted_recommendations + w3·message_interest + w4·context + w5·importance + w6·novelty
 − w7·repetition − w8·declared_disinterest`, with exposure rotation and numbered editions per reader.
The current `rank()` in `src/scores.js` is its first, small, explainable form.

## Moderation bots (AmbitionsAndRights.md)
Moderator bot: one forcing bit (Malicious/Adult-enforcing), cannot be rated down, may set power users but not moderators;
second bot: all six bits, advisory, can be rated. Endpoint for the first exists (`/api/metabot/vote`, key in `METABOT_KEY`).

## Priority aid (ChatIdea §9)
`priority = user_value × architectural_relevance × implementation_confidence / (development_cost + maintenance_cost + risk)`
