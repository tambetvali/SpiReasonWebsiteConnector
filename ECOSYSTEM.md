# Laegna ecosystem: mission, vision, tools — and what this connector must honour

This is a reading of the user's own repositories, kept here so the connector stays
compatible with them. Sources read on 2026-… (see the repository list at the end):
`tambetvali/LaegnaAI-MCP` and `tambetvali/LaeGOS-AI` (README, `LaGOS-MCP/Trivia`,
`render.yaml`).

## Mission

**MCP is the way to give an AI a permanent plugin.** LaegnaAI-MCP puts it plainly: a plugin
is either *a static tool without login* (a handheld calculator's counterpart for an AI) or
*the user's own account connected through a login*, where inside the tool more can be
connected. The mission of LaeGOS-AI is the same effort at the operating-system level:
Laegna's mathematics, logic, number systems and databases presented to an AI as tools it
can always rely on.

So the connector must exist in **both modes at once**, and must say which mode a call is in.

## Vision

- **An AI always knows Laegna and SpiReason exist.** A connector is "permanent,
  documented and hard-coded": the AI should never have to be told what it is talking to.
- **Three primary links, then a special two.** `MAIN_3` = home, collections, studybook;
  `SPECIAL_2` = symbolics, licence. This ordering is the project's own, and the connector
  repeats it rather than inventing one.
- **Source and reader are different readers of the same page.** Notion holds the source,
  Notaku is the readable copy: *external links run to Notaku, AI links run to Notion, and
  the AI is told the Notaku link exists as the user's alternative.*
- **Content grows slowly and honestly.** Lists, tables, chapters, glossaries, licenses,
  logos and slogans are first-class resources, not an afterthought.
- **A plugin can instruct an AI to use other plugins.** A tool may be nothing but an
  instruction — a skill — that tells the AI what to do next.

## Tools the ecosystem already defines

| Tool | What it returns | Where it comes from |
|---|---|---|
| `get_main_links` | `{about, main_3, special_2}` | `LaGOS-MCP/Trivia/Lagos-Mcp.py` |
| about box | one paragraph, short enough to sit in context beside other tools | `ABOUT` constant |
| index dictionary | Laegna words and the resource each points to | `LaeGOS-AI` README |
| categories | Laegna Math, Physics, Logecs — short and long formats, JSON | `LaeGOS-AI` README |
| conversions | number systems, four truth values, digits | `LaeGOS-AI` README |
| flashcards | question/answer cards generated from the JSON sources | `LaGOS-FlashCards` |
| comments and work data | an AI leaves data on a link or resource; it is available to the next request | `LaeGOS-AI` README |
| sitemap and repo lists | spireason sitemap in json and xml, repository names with commentaries | `LaeGOS-AI` README |

The connector implements the same shapes so that one AI can hold both in context without
translating between them (see `src/ecosystem.js` and `/mcp/view`'s tool list).

## What this means for our MCP surfaces

**View (no login).** Read-only, anonymous, and safe to leave enabled permanently. It offers
`get_main_links` with the ecosystem's own `MAIN_3`/`SPECIAL_2`, the catalog, rooms, links and
summaries — the "static tool" mode, exactly as LaegnaAI-MCP describes it.

**Edit (login).** Every call carries an actor (`x-laegos-actor`), and every write is
attributed to that actor. It offers the same tools plus status, bits, reports, hiding flags,
posting, and leaving comments/work data on a link — the second mode, "your account through a
login".

**Compatibility rules both surfaces follow**

1. Tool results are **JSON objects with the ecosystem's own key names** (`about`,
   `main_3`, `special_2`), so an AI that already knows `lagos-mcp` needs no new schema.
2. **Notion/Notaku pairing is carried in every link record**: `forHuman`, `forAi`,
   `userAlternative`. Nothing in the connector ever hands a human a Notion link when the
   Notaku copy is known.
3. **Customization is per user, and two-sided.** A user can change their own profile,
   collections, and which scores they show; and, from their own side, they can drop the
   bot's verification, hide boring and suspicious flags, and choose the ordering.
   The one thing a user cannot do is hide an **enforced violation**: it is hard-forced by
   the gate (OpenAI moderation or a trusted report), and it stands in their own view too.
4. **A user's own profile and comments cannot be disabled.** The catalog visibility switch
   governs *catalog listing*, never the user's own view: they always see their own profile
   and their own comments. Only an enforced violation can take those out of their own view.
5. **A tool may be a skill.** `how_to_use` and `ecosystem_brief` return instructions, not
   data, so an AI can be told what to do with other plugins.
6. **The connector is a sibling, not a replacement.** It links to LaegnaAI-MCP and
   LaeGOS-AI in its `about` box, and its `main_3` is theirs.

## Repositories this must stay compatible with

- `tambetvali/LaegnaAI-MCP` — MCP coverage and usage, the studio forms, the `ABOUT`/`MAIN_3`
  convention.
- `tambetvali/LaeGOS-AI` — LaGOS-MCP (Trivia, Claude), LaeGOS-Database, SheepCounter,
  StudyBook, flashcards; already deploys to Render through `render.yaml` with
  `healthCheckPath: /mcp`, which is why our Render blueprint keeps `/mcp/view` answering.
- `tambetvali/SpiReasonChristmas2026` — the source of the main site.
- `tambetvali/SpiReasonWebsiteConnector` — this repository.
