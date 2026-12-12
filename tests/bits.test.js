import { test } from "node:test";
import assert from "node:assert/strict";
import { hexagram, trigram, deriveBits, compareUsers, weightedScore, voteWeight, crownOf, defaultSettings, OWNER_EMAIL, BITS, FLAGS } from "../src/bits.js";
import { visibleUser } from "../src/store.js";

test("the three positive bits are interesting, verified, trust", () => {
  assert.equal(BITS.INTERESTING, 1);
  assert.equal(BITS.VERIFIED, 2);
  assert.equal(BITS.TRUST, 4);
});

test("all eight trigrams come out in the I Ching's own order", () => {
  const names = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) => trigram(bits).element);
  assert.deepEqual(names, ["Earth", "Mountain", "Water", "Wind", "Thunder", "Fire", "Lake", "Heaven"]);
});

test("a set bit is yang and an unset bit is yin, drawn bottom-up", () => {
  const t = trigram(BITS.INTERESTING);           // only interesting: 001
  assert.deepEqual(t.lines.map((l) => l.solid), [1, 0, 0]);
});

test("six bits make a King Wen hexagram", () => {
  assert.equal(hexagram(0b000000).number, 2);    // Earth over Earth
  assert.equal(hexagram(0b111111).number, 1);    // Heaven over Heaven
  assert.equal(hexagram(0b000111).number, 11);   // low 111 = Heaven, high 000 = Earth: Peace
  assert.equal(hexagram(0b111000).number, 12);   // Earth above Heaven = Standstill
  const h = hexagram(0b000111);
  assert.equal(h.text, "Earth above Heaven");
  assert.equal(h.lines.length, 6);
});

test("every one of the 64 hexagrams has a number and a name", () => {
  const seen = new Set();
  for (let bits = 0; bits < 64; bits += 1) {
    const h = hexagram(bits);
    assert.ok(h.number >= 1 && h.number <= 64, `bad number for ${bits}`);
    assert.ok(h.title && h.text, `missing name for ${bits}`);
    seen.add(h.number);
  }
  assert.equal(seen.size, 64);
});

test("a stranger's vote is a whisper, a trusted voter's vote carries the score", () => {
  // The score is an average, so a lone stranger still reads 4; the weight is what differs.
  const strangerWeight = voteWeight(0);
  const trustedWeight = voteWeight(BITS.TRUST);
  assert.ok(trustedWeight >= strangerWeight * 10, `trust ${trustedWeight} vs stranger ${strangerWeight}`);
  // One trusted vote against nine strangers pulls the mean well above the strangers' own.
  const crowd = [{ value: 1, voterBits: 0 }, { value: 1, voterBits: 0 }, { value: 1, voterBits: 0 },
    { value: 1, voterBits: 0 }, { value: 1, voterBits: 0 }, { value: 1, voterBits: 0 },
    { value: 1, voterBits: 0 }, { value: 1, voterBits: 0 }, { value: 1, voterBits: 0 },
    { value: 5, voterBits: BITS.TRUST }];
  const withTrust = weightedScore(crowd);
  const withoutTrust = weightedScore(crowd.map((v) => ({ ...v, voterBits: 0 })));
  assert.ok(withTrust > withoutTrust + 0.5, `withTrust ${withTrust} vs without ${withoutTrust}`);
});

test("bare-number votes still average without NaN", () => {
  assert.equal(weightedScore([4, 2, 1]), 2.33);
  assert.equal(weightedScore([]), 0);
});

test("ordering: trust, then verified, then interesting", () => {
  const users = [{ id: "trust", bits: 4 }, { id: "verified", bits: 2 }, { id: "interesting", bits: 1 }, { id: "none", bits: 0 }];
  const asc = [...users].sort((a, b) => compareUsers(a, b, { direction: "asc" })).map((u) => u.id);
  assert.deepEqual(asc, ["trust", "verified", "interesting", "none"]);
  const desc = [...users].sort((a, b) => compareUsers(a, b, { direction: "desc" })).map((u) => u.id);
  assert.deepEqual(desc, ["none", "interesting", "verified", "trust"]);
});

test("an enforced violation clears trust", () => {
  const bits = deriveBits({ own: 7, flags: FLAGS.VIOLATION });
  assert.equal(bits & BITS.TRUST, 0);
  assert.equal(bits & FLAGS.VIOLATION, FLAGS.VIOLATION);
});

test("the owner, the bot and the verified wear a crown that votes cannot remove", () => {
  assert.equal(crownOf({ id: "x", isOwner: true, bits: 0 }), "owner");
  assert.equal(crownOf({ id: "x", email: OWNER_EMAIL, bits: 0 }), "owner");
  assert.equal(crownOf({ id: "laegna-spireason-bot", isBot: true, bits: 0 }), "bot");
  assert.equal(crownOf({ id: "y", bits: BITS.VERIFIED }), "verified");
  assert.equal(crownOf({ id: "z", bits: BITS.INTERESTING }), null);
  // The owner's crown survives a profile whose votes left every positive bit at zero.
  const view = visibleUser({ id: "owner", email: OWNER_EMAIL, bits: 0, flags: 0 });
  assert.equal(view.crown, "owner");
  assert.ok(view.crownLabel);
});

test("a viewer can switch verification off in their own case, and Defaults puts it back", () => {
  const stored = { id: "ann", bits: BITS.VERIFIED | BITS.INTERESTING, flags: 0 };
  assert.equal(visibleUser(stored).bits & BITS.VERIFIED, BITS.VERIFIED);
  assert.equal(visibleUser({ ...stored, mask: BITS.VERIFIED }).bits & BITS.VERIFIED, 0);
  // The mask never touches the other bits, and never the stored profile.
  assert.equal(visibleUser({ ...stored, mask: BITS.VERIFIED }).bits & BITS.INTERESTING, BITS.INTERESTING);
  assert.equal(stored.bits & BITS.VERIFIED, BITS.VERIFIED);
  assert.deepEqual(defaultSettings().visibility, { trust: true, verified: true, interesting: true });
  assert.equal(defaultSettings().verified, true);
});
