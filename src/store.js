// One store for both hosts: Cloudflare Durable Objects (SQLite) in production on Workers —
// the data lives in the hosting server itself, with nothing to configure — and, for a plain
// Node host, JSON files on disk (or a Postgres, if one is given).
//
// The server never talks to a database directly: it asks a store. `run.js` mounts the same
// four faces on Node, so the connector runs identically on Cloudflare and on Render, and
// whichever hoster is available today is the one that serves it.
import { hexagram, deriveBits, compareUsers, crownOf, crownLabel, BITS, FLAGS } from "./bits.js";
import { linkVisibility, sortLinks, classify } from "./links.js";

export const BOT = "laegna-spireason-bot";
export const BOT_NAME = "Laegna SpiReason bot";

export function now() { return Date.now(); }

export function newId(prefix = "") {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}${Date.now().toString(36)}${rand}`;
}

// ---------------------------------------------------------------- users and status

export function emptyUser(id) {
  return {
    id, handle: id, display: id, bio: "", avatar: "", banner: "",
    providers: {}, bits: 0, bot_suggested: 1, status: "",
    visible: 1, presence_visible: 1, chat_enabled: 1,
    visibility: { trust: 1, verified: 1, interesting: 1 },
    hidden_flags: 0, created_at: now(), last_seen: 0,
  };
}

// What a viewer actually sees: their own case can drop the bot's verification and hide
// soft flags, and no one can hide an enforced violation.
export function visibleUser(user, { hideFlags = true } = {}) {
  const bits = Number(user.bits || 0);
  const flags = Number(user.flags || 0) & (hideFlags ? ~(FLAGS.BORING | FLAGS.SUSPICIOUS) & 63 : 63);
  const mask = Number(user.mask || 0);          // the viewer switched verification off in their own case
  const shown = ((bits & 7) & ~(mask & BITS.VERIFIED)) | flags;
  const crown = crownOf({ ...user, bits: bits & 7 });
  return {
    id: user.id,
    handle: user.handle || user.id,
    display: user.display || user.handle || user.id,
    bio: user.bio || "",
    avatar: user.avatar || "",
    banner: user.banner || "",
    status: user.status || "",
    bits: shown,
    positive: bits & 7,
    flags,
    botSuggested: Boolean(user.bot_suggested),
    visibility: user.visibility || { trust: 1, verified: 1, interesting: 1 },
    hexagram: hexagram(shown),
    crown,
    crownLabel: crownLabel(crown),
    providers: Object.keys(user.providers || {}),
    last_seen: user.last_seen || 0,
  };
}

export function rankUsers(users, { axis = "strength", direction = "asc" } = {}) {
  const key = (u) => {
    const bits = Number(u.bits || 0);
    if (axis === "trust") return (bits & BITS.TRUST) ? 1 : 0;
    if (axis === "verified") return (bits & BITS.VERIFIED) ? 1 : 0;
    if (axis === "interesting") return (bits & BITS.INTERESTING) ? 1 : 0;
    return null;
  };
  if (axis !== "strength") {
    const sign = direction === "desc" ? -1 : 1;
    return [...users].sort((a, b) => sign * (key(a) - key(b)) || String(a.id).localeCompare(String(b.id)));
  }
  return [...users].sort((a, b) => compareUsers(a, b, { direction }));
}

// ---------------------------------------------------------------- rooms: public, private, channels, topics

export const ROOM_KINDS = ["public", "private", "channel", "topic"];

export function roomId(kind, slug, parent = "") {
  const clean = String(slug || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  if (!clean) return "";
  if (kind === "channel") return `c-${clean}`;
  if (kind === "topic") return `${parent || "c-general"}/t-${clean}`;
  if (kind === "private") return `p-${clean}`;
  return clean;
}

export function canReadRoom(room, userId) {
  if (!room) return false;
  if (room.kind === "public" || room.kind === "channel" || room.kind === "topic") return true;
  if (room.kind === "private") return Boolean(userId) && (room.owner === userId || (room.members || []).includes(userId));
  return false;
}

export function canWriteRoom(room, user) {
  if (!room) return false;
  if (!canReadRoom(room, user && user.id)) return false;
  if (room.kind === "private") return Boolean(user);
  if (room.kind === "topic" || room.kind === "channel") {
    if (room.locked) return Boolean(user && user.id === room.owner);
    return Boolean(user && user.id);
  }
  if (room.kind === "public" && room.locked) return Boolean(user && user.id === room.owner);
  return true;
}

export function canCreateRoom(user, kind) {
  if (!user || !user.id) return false;
  if (kind === "public") return Boolean(user.id === BOT || user.admin);
  return ROOM_KINDS.includes(kind);
}

export function topicOf(room) {
  return room && room.topic ? String(room.topic) : "";
}

// ---------------------------------------------------------------- link collections

export function linkBits(link, { authorBits = 0 } = {}) {
  const own = Number(link.bits || 0) & 7;
  const fromTrust = (Number(authorBits) & BITS.TRUST) ? BITS.TRUST : 0;
  return own | fromTrust;
}

export function presentLinks(links, { verbose = false, trustedAuthors = [] } = {}) {
  const out = [];
  for (const link of links) {
    const authorBits = trustedAuthors.includes(link.owner) ? BITS.TRUST : 0;
    const verdict = linkVisibility(link, { authorBits, verbose });
    if (!verdict.visible) continue;
    out.push({
      id: link.id,
      url: link.url,
      host: link.host || classify(link.url).host,
      kind: link.kind || classify(link.url).kind,
      title: link.title || link.url,
      docstring: link.docstring || "",
      summary: link.summary || "",
      thumbnail: link.thumbnail || "",
      owner: link.owner,
      collection: link.collection || "default",
      flags: Number(link.flags || 0),
      bits: linkBits(link, { authorBits }),
      why: verdict.why,
    });
  }
  return out;
}

// The dataset one page becomes. The Hugging Face bot learns from these records, so they
// carry the pairing rule with them: the human link, the AI link, and the user's alternative.
export function trainingRecord(link) {
  const pair = classify(link.url);
  return {
    id: link.id,
    url: link.url,
    forHuman: link.forHuman || (pair.kind === "notion-source" ? link.alternate || link.url : link.url),
    forAi: link.forAi || link.url,
    userAlternative: pair.kind === "notion-source" ? link.alternate || "" : "",
    title: link.title || "",
    docstring: link.docstring || "",
    summary: link.summary || "",
    host: link.host || "",
    kind: pair.kind,
    fetchedAt: link.fetched_at || 0,
    text: link.text || "",
  };
}

export { hexagram, deriveBits, compareUsers, BITS, FLAGS, linkVisibility, sortLinks };
