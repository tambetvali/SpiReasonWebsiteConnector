// Scores: six bits become six numbers, and the numbers become one scale from -10 to 10.
// Pure functions, no storage: the chat room feeds them votes, the tests feed them examples.
//
// The six lines of the hexagram, top to bottom: 6 Verified, 5 Trusted, 4 Interesting (the upper
// trigram, "yang when true"), 3 Boring, 2 Suspected, 1 Malicious (the lower trigram, "yin when set").

export const AWARDS = ["verified", "trusted", "interesting"];
export const REPORTS = ["boring", "suspected", "malicious"];
export const AXES = [...AWARDS, ...REPORTS];

// A vote counts by who gives it, in steps of four: a hand, a power user, an administrator.
export const ROLE_WEIGHT = { user: 1, power: 4, admin: 16, owner: 16, metabot: 16, self: 0 };
export const ENFORCERS = ["admin", "owner", "metabot"];

const POSITIVE = { verified: 0.5, trusted: 0.4, interesting: 0.3 };
const NEGATIVE = { boring: 0.3, suspected: 0.5, malicious: 1 };

export function roleWeight(role, voterBits = 0) {
  const base = ROLE_WEIGHT[role] ?? 1;
  // A voter who is themselves verified or trusted counts double among plain users.
  return role === "user" && (voterBits & (2 | 4)) ? 2 : base;
}

// votes: [{ axis, weight }]  ->  { axis: S }  (the sum of weights per axis)
export function tally(votes) {
  const sums = Object.fromEntries(AXES.map((a) => [a, 0]));
  for (const v of votes || []) if (sums[v.axis] !== undefined) sums[v.axis] += Number(v.weight) || 0;
  return sums;
}

// One axis as a level: 4^level = 1 + S, so each step up needs four times the weight.
export const level = (sum) => Math.log(1 + Math.max(0, sum)) / Math.log(4);

// The internal measure: positives minus negatives, between -2 and 2.
export function internal(sums) {
  let m = 0;
  for (const a of AWARDS) m += POSITIVE[a] * level(sums[a]);
  for (const a of REPORTS) m -= NEGATIVE[a] * level(sums[a]);
  return Math.max(-2, Math.min(2, m));
}

// -2..2 to -10..10. Between -1 and 1 the line is straight (times five). Beyond it the scale
// opens in powers of four, so the last five points are earned, not handed out: 4^(|m|-1).
export function display(m) {
  const a = Math.min(2, Math.abs(m));
  const v = a <= 1 ? 5 * a : 5 + 5 * (Math.pow(4, a - 1) - 1) / 3;
  return Math.round(Math.sign(m) * v * 10) / 10;
}

export function scoreOf(votes) {
  const sums = tally(votes);
  const levels = Object.fromEntries(AXES.map((a) => [a, Math.round(level(sums[a]) * 100) / 100]));
  return { levels, score: display(internal(sums)), sums };
}

// The three views of one target. votes: [{ axis, weight, role, voter }]
//   common   everybody's votes except the author's own (that is ambition)
//   personal what the viewer themselves set
//   enforced six bits, set only by administrators, the owner and the metabot
//   ambition the author's own six bits
export function views(votes, viewer) {
  const list = votes || [];
  const common = scoreOf(list.filter((v) => v.role !== "self"));
  const personal = scoreOf(list.filter((v) => viewer && v.voter === viewer && v.role !== "self")
    .map((v) => ({ axis: v.axis, weight: 16 })));
  const enforcedBits = Object.fromEntries(AXES.map((a) => [a,
    list.some((v) => v.axis === a && ENFORCERS.includes(v.role)) ? 1 : 0]));
  const ambition = Object.fromEntries(AXES.map((a) => [a, list.some((v) => v.axis === a && v.role === "self") ? 1 : 0]));
  // Malicious takes the post away: an enforcer set it, or the crowd's weight reached level two.
  const removed = Boolean(enforcedBits.malicious) || common.levels.malicious >= 2;
  return { common, personal, enforced: enforcedBits, ambition, removed };
}

// A message its author calls boring on purpose (a background check, a confirmed link, the result of a diff)
// is information, not a contribution: it is neither reported nor lifted. It takes the lowest tier, and
// inside the tier it keeps its place in time, so those who scroll up find it in order.
export const isInfo = (view) => Boolean(view.ambition.boring) && !view.ambition.interesting;

// Order, not filter: everything stays, the better-scored comes first, newer first among equals.
// `picks` are the readers' one-message-of-the-day choices: a separate, favoured kind of interest.
export function rank(view, authorScore, at, now, picks = 0) {
  if (isInfo(view)) return -1e6 + at / 1e9;
  const age = Math.max(0, (now - at) / 60000);
  const recency = 0.5 / (1 + age / 30);
  const amb = view.ambition;
  const ambition = 0.25 * ((amb.interesting ? 1 : 0) + (amb.trusted ? 1 : 0) + (amb.verified ? 1 : 0)
    - (amb.boring ? 1 : 0) - (amb.suspected ? 1 : 0));          // the last line, set by oneself, is "adult": a label, not a penalty
  return view.common.score + view.personal.score + 0.3 * (authorScore || 0) + ambition + recency
    + Math.min(3, 0.75 * picks);
}
