import { test } from "node:test";
import assert from "node:assert/strict";
import { level, display, internal, scoreOf, views, rank, roleWeight, tally, isInfo } from "../src/scores.js";

test("each level needs four times the weight", () => {
  assert.equal(level(0), 0);
  assert.equal(level(3), 1);
  assert.equal(level(15), 2);
});
test("the scale is straight to five and opens in powers of four to ten, symmetric", () => {
  assert.equal(display(0), 0);
  assert.equal(display(1), 5);
  assert.equal(display(2), 10);
  assert.equal(display(-2), -10);
  assert.equal(display(-1), -5);
  assert.ok(display(1.5) > 5 && display(1.5) < 7.6);
});
test("votes weigh by role in steps of four; a self vote weighs nothing in the common score", () => {
  assert.equal(roleWeight("admin"), 16);
  assert.equal(roleWeight("power"), 4);
  assert.equal(roleWeight("user"), 1);
  const v = views([{ axis: "interesting", weight: 0, role: "self", voter: "a" }]);
  assert.equal(v.common.score, 0);
  assert.equal(v.ambition.interesting, 1);
});
test("an administrator's malicious removes; a crowd of power users can too, a few users cannot", () => {
  assert.equal(views([{ axis: "malicious", weight: 16, role: "admin", voter: "x" }]).removed, true);
  assert.equal(views([{ axis: "malicious", weight: 1, role: "user", voter: "x" }]).removed, false);
  const crowd = Array.from({ length: 4 }, (_, i) => ({ axis: "malicious", weight: 4, role: "power", voter: `p${i}` }));
  assert.equal(views(crowd).removed, true);
  assert.equal(views(crowd).enforced.malicious, 0);
});
test("the personal view is the viewer's own votes only", () => {
  const votes = [{ axis: "boring", weight: 1, role: "user", voter: "me" }, { axis: "interesting", weight: 4, role: "power", voter: "other" }];
  assert.ok(views(votes, "me").personal.score < 0);
  assert.equal(views(votes, "nobody").personal.score, 0);
});
test("priority orders, newer first among equals, a better score first", () => {
  const now = 1e9;
  const a = views([]), b = views([{ axis: "interesting", weight: 4, role: "power", voter: "p" }]);
  assert.ok(rank(b, 0, now - 3600000, now) > rank(a, 0, now - 60000, now) - 1);
  assert.ok(rank(a, 0, now, now) > rank(a, 0, now - 3600000, now));
  assert.equal(scoreOf([]).score, 0);
  assert.equal(internal(tally([])), 0);
});

test("a message its author calls boring is information: lowest tier, in time order inside it", () => {
  const info = views([{ axis: "boring", weight: 0, role: "self", voter: "bot" }]);
  const plain = views([]);
  assert.equal(isInfo(info), true);
  const now = 2e12;
  assert.ok(rank(info, 0, now, now) < rank(plain, 0, now - 86400000, now) - 1000);
  assert.ok(rank(info, 0, now, now) > rank(info, 0, now - 3600000, now));   // newer first among them
  const both = views([{ axis: "boring", weight: 0, role: "self", voter: "a" }, { axis: "interesting", weight: 0, role: "self", voter: "a" }]);
  assert.equal(isInfo(both), false);
});
test("a reader's pick of the day lifts a message", () => {
  const v = views([]);
  assert.ok(rank(v, 0, 1e12, 1e12, 2) > rank(v, 0, 1e12, 1e12, 0) + 1);
});
