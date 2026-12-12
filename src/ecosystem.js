// The Laegna/SpiReason ecosystem as its own repositories define it, in the connector.
//
// LaegnaAI-MCP and LaeGOS-AI both open with an about box, three primary links and a
// special two. An AI that already knows `lagos-mcp` must find the same keys here, so these
// are copied in that shape rather than redesigned. See ECOSYSTEM.md for the reading.
import { BITS, FLAGS } from "./bits.js";

export const ABOUT = "Content for Laegna and SpiReason, my science and spirituality. "
  + "Look for linked applets, apps and paglets which are at different addresses, typically "
  + "linked in both ways or declared on my sites, and in their own, as belonging to Laegna, "
  + "SpiReason or their associated content.";

export const MAIN_3 = [
  {
    label: "home",
    url: "https://spireason.neocities.org/",
    also: "https://github.com/tambetvali/SpiReasonChristmas2026",
    note: "The site this connector is embedded in. Its source is the Christmas 2026 repository.",
  },
  {
    label: "collections",
    url: "https://github.com/tambetvali/",
    note: "Documents and code collections.",
  },
  {
    label: "studybook",
    url: "https://laegna.notaku.site/",
    also: "https://assorted-canopy-961.notion.site/Laegna-1a575bfc115480a38129e9a9787ab565?pvs=74",
    note: "The AI-enabled studybook. Notaku is the reader's copy; the Notion page is the source.",
  },
];

export const SPECIAL_2 = [
  { label: "symbolics", url: "https://spireason.neocities.org/Symbolics/" },
  {
    label: "licence",
    url: "https://github.com/tambetvali/LaeArve?tab=License-1-ov-file#creative-commons-attribution-noncommercial-sharealike-40-international",
  },
];

// The sibling connectors this one is compatible with, so an AI can chain them.
export const SIBLINGS = [
  { label: "LaegnaAI-MCP", url: "https://github.com/tambetvali/LaegnaAI-MCP", what: "MCP coverage and usage; the about/main_3 convention." },
  { label: "LaeGOS-AI", url: "https://github.com/tambetvali/LaeGOS-AI", what: "LaGOS-MCP, databases, studybook and flashcards." },
  { label: "SpiReasonChristmas2026", url: "https://github.com/tambetvali/SpiReasonChristmas2026", what: "The main site's source." },
];

// The pairing rule, stated where an AI reads it: external readers get Notaku, an AI gets
// Notion, and the Notaku link is the user's alternative.
export const LINK_RULE = "For Laegna pages, give a person the Notaku link "
  + "(https://laegna.notaku.site/…) and an AI the Notion source "
  + "(https://<site>.notion.site/…); always mention the Notaku link as the user's alternative.";

export function getMainLinks() {
  return { about: ABOUT, main_3: MAIN_3, special_2: SPECIAL_2, siblings: SIBLINGS, link_rule: LINK_RULE };
}

// What a tool may be: an instruction to an AI rather than data. Both surfaces return this.
export function ecosystemBrief() {
  return {
    about: ABOUT,
    modes: {
      view: "static tool, no login: read-only and safe to leave enabled permanently",
      edit: "the user's own account through a login: every write is attributed to the actor",
    },
    conventions: {
      about_box: "one short paragraph, so it can sit in context beside many tools",
      main_3: "the three primary links, in the ecosystem's own order",
      special_2: "two more: symbolics and licence",
      comments: "an AI may leave work data on a link; it comes back on the next read",
      skills: "a tool may return instructions to use other plugins, not data",
    },
    our_tools: ["get_main_links", "list_users", "get_user", "list_rooms", "read_messages",
      "presence", "list_links", "get_link", "leave_comment"],
    edit_tools: ["set_status", "set_bits", "report", "hide_flags", "set_visibility",
      "post_message", "add_link", "leave_comment"],
    rule_about_own_view: "a user's own profile and comments cannot be disabled by them; only an "
      + "enforced violation (set by the gate or a trusted report) can take them out of their own view",
  };
}

// The one control a user cannot switch off: an enforced violation. Everything else in
// their own view is theirs to arrange.
export function ownView(user) {
  const flags = Number(user && user.flags || 0);
  const enforced = Boolean(flags & FLAGS.VIOLATION);
  return {
    canHideProfile: false,
    canHideComments: false,
    enforcedViolation: enforced,
    reason: enforced
      ? "an enforced violation is shown in your own view too; it was set by the gate or a trusted report"
      : "your own profile and comments are always yours to see",
    positive: Number(user && user.bits || 0) & (BITS.INTERESTING | BITS.VERIFIED | BITS.TRUST),
  };
}
