// Names: which rooms are official, which words nobody may take as a username, and how a room name is read.
// Internally the central areas are laegna, spireason, classic, cosmos and metacosmos (the first four sit under
// metacosmos, which is assumed, not written). "metacosmos/laegna" means "laegna"; any other "metacosmos/x" is a
// room of its own under metacosmos.

export const OFFICIAL = {
  lobby:       { title: "Coffee",                    kind: "coffee" },
  laegna:      { title: "Laegna Coffee",             kind: "coffee" },
  spireason:   { title: "Coffee SpiReason",          kind: "coffee" },
  cosmos:      { title: "Coffee Cosmos",             kind: "coffee" },
  ai:          { title: "AI Gathering",              kind: "gathering" },
  science:     { title: "Science Gathering",         kind: "gathering" },
  spirituality:{ title: "Spirituality Gathering",    kind: "gathering" },
  classic:     { title: "Classic Cosmos Gathering",  kind: "gathering" },
  metacosmos:  { title: "Metacosmos",                kind: "meta" },
};
// The four under metacosmos; the rooms it advertises.
export const UNDER_META = ["laegna", "spireason", "classic", "cosmos"];
// What a room advertises in its AD column when nothing else has been chosen.
export const DEFAULT_ADS = { metacosmos: UNDER_META, laegna: ["metacosmos"], spireason: ["metacosmos"], cosmos: ["metacosmos"], classic: ["metacosmos"], lobby: ["metacosmos"] };

// Words no user may take as a username (the owner may): the official areas, the roles, the places.
export const RESERVED = [...Object.keys(OFFICIAL), "coffee", "gathering", "gatherings", "admin", "administrator", "moderator", "mod",
  "metabot", "bot", "system", "root", "support", "staff", "chat", "api", "laegos", "laegos-ai", "atheist", "everyone", "all", "here"];
export const isReserved = (n) => RESERVED.includes(String(n || "").toLowerCase());

export function normalizeRoom(name) {
  let n = String(name == null ? "" : name).trim().toLowerCase();
  if (!n) return "lobby";
  if (n.startsWith("metacosmos/")) {
    const rest = n.slice("metacosmos/".length);
    if (OFFICIAL[rest] && rest !== "metacosmos") return rest;      // the official ones are only themselves
  }
  return n;
}
export const roomTitle = (n) => (OFFICIAL[n] && OFFICIAL[n].title) || n;
export const validRoomName = (n) => /^[a-z0-9-]{2,24}\/[a-z0-9-]{1,32}$/.test(n) || /^[a-z0-9-]{2,32}$/.test(n);
