// Six bits = two trigrams = one I Ching hexagram.
// Lower trigram (bits 0-2) = the user's positive side, upper trigram (bits 3-5) = the
// flags side. Positive bits: Interesting 1, Verified 2, Trust 4. Flag bits:
// Boring 8, Suspicious 16, Violation 32 (only the OpenAI gate or a trusted reporter
// can set it, and when the gate sets it the bit is enforced).
// Names follow the King Wen sequence: upper trigram above lower trigram.

export const BITS = { INTERESTING: 1, VERIFIED: 2, TRUST: 4 };
export const FLAGS = { BORING: 8, SUSPICIOUS: 16, VIOLATION: 32 };
export const AXES = ["trust", "verified", "interesting"]; // strongest first
export const ENFORCED = 32; // violation set by the moderation gate: cannot be hidden

const TRIGRAMS = {
  0: { glyph: "\u2637", name: "Kun", image: "Earth" },
  1: { glyph: "\u2636", name: "Gen", image: "Mountain" },
  2: { glyph: "\u2635", name: "Kan", image: "Water" },
  3: { glyph: "\u2634", name: "Xun", image: "Wind" },
  4: { glyph: "\u2633", name: "Zhen", image: "Thunder" },
  5: { glyph: "\u2632", name: "Li", image: "Fire" },
  6: { glyph: "\u2631", name: "Dui", image: "Lake" },
  7: { glyph: "\u2630", name: "Qian", image: "Heaven" },
};

// King Wen order, indexed by lower * 8 + upper: [hexagram number, "Upper above Lower"].
const KING_WEN = [[2,"Kun above Kun"],[23,"Gen above Kun"],[8,"Kan above Kun"],[20,"Xun above Kun"],[16,"Zhen above Kun"],[35,"Li above Kun"],[45,"Dui above Kun"],[12,"Qian above Kun"],[15,"Kun above Gen"],[52,"Gen above Gen"],[39,"Kan above Gen"],[53,"Xun above Gen"],[62,"Zhen above Gen"],[56,"Li above Gen"],[31,"Dui above Gen"],[33,"Qian above Gen"],[7,"Kun above Kan"],[4,"Gen above Kan"],[29,"Kan above Kan"],[59,"Xun above Kan"],[40,"Zhen above Kan"],[64,"Li above Kan"],[47,"Dui above Kan"],[6,"Qian above Kan"],[46,"Kun above Xun"],[18,"Gen above Xun"],[48,"Kan above Xun"],[57,"Xun above Xun"],[32,"Zhen above Xun"],[50,"Li above Xun"],[28,"Dui above Xun"],[44,"Qian above Xun"],[24,"Kun above Zhen"],[27,"Gen above Zhen"],[3,"Kan above Zhen"],[42,"Xun above Zhen"],[51,"Zhen above Zhen"],[21,"Li above Zhen"],[17,"Dui above Zhen"],[25,"Qian above Zhen"],[36,"Kun above Li"],[22,"Gen above Li"],[63,"Kan above Li"],[37,"Xun above Li"],[55,"Zhen above Li"],[30,"Li above Li"],[49,"Dui above Li"],[13,"Qian above Li"],[19,"Kun above Dui"],[41,"Gen above Dui"],[60,"Kan above Dui"],[61,"Xun above Dui"],[54,"Zhen above Dui"],[38,"Li above Dui"],[58,"Dui above Dui"],[10,"Qian above Dui"],[11,"Kun above Qian"],[26,"Gen above Qian"],[5,"Kan above Qian"],[9,"Xun above Qian"],[34,"Zhen above Qian"],[14,"Li above Qian"],[43,"Dui above Qian"],[1,"Qian above Qian"]];

// Well-known English titles that read better on a profile than the literal image.
const TITLES = {
  1: "The Creative", 2: "Earth", 11: "Peace", 12: "Standstill", 63: "After Completion",
  64: "Before Completion", 29: "The Abysmal", 30: "The Clinging", 24: "Return",
  15: "Modesty", 16: "Enthusiasm", 51: "The Arousing", 52: "Keeping Still",
  57: "The Gentle", 58: "The Joyous", 5: "Waiting", 6: "Conflict", 7: "The Army",
  10: "Treading", 13: "Fellowship", 14: "Great Possession", 18: "Work on the Decayed",
  21: "Biting Through", 22: "Grace", 26: "Taming Power", 27: "Nourishment",
  28: "Great Excess", 31: "Influence", 32: "Duration", 33: "Retreat", 34: "Great Power",
  35: "Progress", 36: "Darkening of the Light", 37: "The Family", 38: "Opposition",
  39: "Obstruction", 40: "Deliverance", 41: "Decrease", 42: "Increase", 43: "Breakthrough",
  44: "Coming to Meet", 45: "Gathering", 46: "Pushing Upward", 47: "Oppression",
  48: "The Well", 49: "Revolution", 50: "The Cauldron", 53: "Development",
  54: "The Marrying Maiden", 55: "Abundance", 56: "The Wanderer", 59: "Dispersion",
  60: "Limitation", 61: "Inner Truth", 62: "Preponderance of the Small", 3: "Difficulty at the Beginning",
  4: "Youthful Folly", 8: "Holding Together", 9: "Small Taming", 17: "Following",
  19: "Approach", 20: "Contemplation", 23: "Splitting Apart", 25: "Innocence",
};

// One trigram on its own: the three positive bits, or any three-bit window.
export function trigram(bits) {
  const value = bits & 7;
  const t = TRIGRAMS[value];
  return {
    bits: value,
    glyph: t.glyph,
    name: t.name,
    element: t.image,
    lines: [0, 1, 2].map((i) => ({ index: i + 1, solid: (value >> i) & 1 })),
  };
}

export function hexagram(bits) {
  const low = bits & 7;
  const high = (bits >> 3) & 7;
  const entry = KING_WEN[low * 8 + high] || [2, "Kun above Kun"];
  const [number, image] = entry;
  return {
    bits: bits & 63,
    number,
    title: TITLES[number] || image,
    image,
    text: `${TRIGRAMS[high].image} above ${TRIGRAMS[low].image}`,
    glyphs: { upper: TRIGRAMS[high].glyph, lower: TRIGRAMS[low].glyph },
    lines: [0, 1, 2, 3, 4, 5].map((i) => ({ index: i + 1, solid: (bits >> i) & 1 })),
  };
}

export function withBit(bits, bit, on) {
  return on ? bits | bit : bits & ~bit;
}

export function hasBit(bits, bit) {
  return (bits & bit) !== 0;
}

export function flagsFrom({ boring = false, suspicious = false, violation = false } = {}) {
  return (boring ? FLAGS.BORING : 0) | (suspicious ? FLAGS.SUSPICIOUS : 0) | (violation ? FLAGS.VIOLATION : 0);
}

export function positiveFrom({ interesting = false, verified = false, trust = false } = {}) {
  return (interesting ? 1 : 0) | (verified ? 2 : 0) | (trust ? 4 : 0);
}

// Ordering: trust, then verified, then interesting. Flags never raise a profile.
// direction "asc" = larger-first (set users first), "desc" = smaller-first.
export function sortKey(bits, direction = "asc") {
  const v = bits & 7;
  return direction === "desc" ? 7 - v : v;
}

export function compareUsers(a, b, { direction = "asc", axis = "strength", hideFlags = false } = {}) {
  const ab = hideFlags ? (a.bits || 0) & 7 : a.bits || 0;
  const bb = hideFlags ? (b.bits || 0) & 7 : b.bits || 0;
  if (axis === "strength") {
    const diff = sortKey(bb, direction) - sortKey(ab, direction);
    if (diff !== 0) return diff;
    // an enforced violation sorts last whatever the direction
    return ((ab & ENFORCED) ? 1 : 0) - ((bb & ENFORCED) ? 1 : 0);
  }
  const bit = BITS[axis.toUpperCase()];
  if (!bit) return 0;
  const av = hasBit(ab, bit) ? 1 : 0;
  const bv = hasBit(bb, bit) ? 1 : 0;
  const diff = direction === "desc" ? av - bv : bv - av;
  if (diff !== 0) return diff;
  return sortKey(bb, "asc") - sortKey(ab, "asc");
}

// Scores are not universal: a vote counts through the voter's own bits. A stranger's vote
// is a whisper, a trusted voter's is the vote that carries the score.
// Integer weights only: a tenth of a point is a rounding trap, and these scale by ten.
export const VOTE_WEIGHT = { none: 1, interesting: 5, verified: 10, trust: 20 };

export function voteWeight(voterBits) {
  if (hasBit(voterBits, BITS.TRUST)) return VOTE_WEIGHT.trust;
  if (hasBit(voterBits, BITS.VERIFIED)) return VOTE_WEIGHT.verified;
  if (hasBit(voterBits, BITS.INTERESTING)) return VOTE_WEIGHT.interesting;
  return VOTE_WEIGHT.none;
}

export function weightedScore(votes) {
  const list = Array.isArray(votes) ? votes : [];
  let sum = 0;
  let weight = 0;
  for (const entry of list) {
    const isObject = entry !== null && typeof entry === "object";
    const value = Number(isObject ? entry.value : entry) || 0;
    const voterBits = Number((isObject ? entry.voterBits : 0) || 0);
    const w = voteWeight(voterBits);
    sum += value * w;
    weight += w;
  }
  if (!weight) return 0;
  const score = sum / weight;
  return Math.round(score * 100) / 100;
}

// Positive bits come from the user's own rating, else from people they trust, else
// from the bot's suggestion. Flag bits are counted separately and are never averaged
// away: the enforced violation always stands.
// `mask` holds the bits a viewer has switched off in their own case: only the VERIFIED bit can
// be switched off, and only ever for the viewer's own view — the stored profile keeps it.
export function deriveBits({ own = null, trusted = [], bot = null, keepFlags = 0, flags = 0, mask = 0 }) {
  let bits = keepFlags & 56;
  const source = own != null ? [own] : trusted.length ? trusted : bot != null ? [bot] : [];
  if (source.length) {
    const score = weightedScore(source);
    bits = withBit(bits, BITS.INTERESTING, score >= 1);
    bits = withBit(bits, BITS.VERIFIED, score >= 2.5);
    bits = withBit(bits, BITS.TRUST, score >= 4.5);
  }
  bits |= flags & 56;
  if (bits & FLAGS.VIOLATION) bits = withBit(bits, BITS.TRUST, false);
  // A user's own verification is on unless they say otherwise in their own case.
  if (mask & BITS.VERIFIED) bits = withBit(bits, BITS.VERIFIED, false);
  return bits & 63;
}

export const ALWAYS_VERIFIED = 2;

// The owner's account, by the e-mail the passport carries.
export const OWNER_EMAIL = "tambetvali@proton.me";

// Crowns stand above the votes: the owner, the bot, and anyone verified keep their
// verification whatever others set. A crown is never removed by a vote or a report;
// only the enforced violation (the gate, or a trusted reporter) can suspend it.
export function crownOf(user) {
  if (!user) return null;
  if (user.isOwner || user.email === OWNER_EMAIL) return "owner";
  if (user.isBot) return "bot";
  if (hasBit(Number(user.bits || 0), BITS.VERIFIED)) return "verified";
  return null;
}

export function crownLabel(kind) {
  return kind === "owner" ? "Crown of the house" : kind === "bot" ? "Crown of the bot" : kind ? "Crown of verification" : "";
}

// What a control returns to when the user presses Defaults: everything on, nothing hidden.
export function defaultSettings() {
  return {
    verified: true,          // the one bit a user may switch off in their own case
    visible: true,
    presenceVisible: true,
    chatEnabled: true,
    visibility: { trust: true, verified: true, interesting: true },
    hidden: { boring: false, suspicious: false, violation: false },
    botVerified: true,
  };
}
