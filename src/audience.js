// Who may see a message. Parsed from directives at the beginning or end of the text, enforced by the
// room (never only hidden in the page). A mention (notification) is not a whisper (visibility).
//
//   @name            notifies; the message stays public
//   @name&whisper    only the named people (and the author) see it; several: @a&whisper @b&whisper or @a@b&whisper
//   &whisper         in a personal channel "owner/...": only the owner (and the author) sees it
//   @name&avoid      everyone but the named people sees it

const HANDLE = "[a-z0-9-]{2,24}";
const TAG = new RegExp(`^((?:@${HANDLE})+)&(whisper|avoid)$`, "i");
const BARE = /^&(whisper|avoid)$/i;

export function parseAudience(text) {
  const raw = String(text || "");
  const words = raw.trim().split(/\s+/).filter(Boolean);
  const take = (list, fromEnd) => {
    const found = [];
    while (list.length) {
      const w = fromEnd ? list[list.length - 1] : list[0];
      if (TAG.test(w) || BARE.test(w)) { found.push(w); if (fromEnd) list.pop(); else list.shift(); } else break;
    }
    return found;
  };
  const body = words.slice();
  const tags = [...take(body, false), ...take(body, true)];
  const out = { text: body.join(" "), to: [], avoid: [], private: false, owner: false, prefix: "" };
  const prefix = [];
  for (const t of tags) {
    const bare = BARE.exec(t);
    if (bare) { if (bare[1].toLowerCase() === "whisper") { out.private = true; out.owner = true; } continue; }
    const m = TAG.exec(t);
    const names = m[1].toLowerCase().split("@").filter(Boolean);
    if (m[2].toLowerCase() === "whisper") { out.private = true; for (const n of names) if (!out.to.includes(n)) out.to.push(n); }
    else for (const n of names) if (!out.avoid.includes(n)) out.avoid.push(n);
  }
  // The tags written at the beginning carry over into the next draft until the writer removes them.
  for (const w of words) { if (TAG.test(w) || BARE.test(w)) prefix.push(w); else break; }
  out.prefix = prefix.join(" ");
  return out;
}

export const hasAudience = (a) => Boolean(a && (a.private || (a.avoid && a.avoid.length)));
export const audienceOf = (a) => hasAudience(a) ? { private: Boolean(a.private), to: a.to || [], avoid: a.avoid || [], owner: Boolean(a.owner) } : null;

// May this viewer see this message? `audience` is the stored object (or its JSON), `room` e.g. "alice/books".
export function canSee(message, viewerId, viewerHandle, audience) {
  const a = typeof audience === "string" ? safeParse(audience) : audience;
  if (!a) return true;
  if (viewerId && message.author && message.author === viewerId) return true;
  const h = String(viewerHandle || "").toLowerCase();
  if (h && (a.avoid || []).includes(h)) return false;
  if (!a.private) return true;
  if (!h) return false;
  if ((a.to || []).includes(h)) return true;
  const room = String(message.room || "");
  return Boolean(a.owner && room.includes("/") && room.split("/")[0].toLowerCase() === h);
}
const safeParse = (s) => { try { return JSON.parse(s); } catch { return null; } };
