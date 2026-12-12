import { test } from "node:test";
import assert from "node:assert/strict";
import { getMainLinks, ecosystemBrief, ownView, MAIN_3, SPECIAL_2, ABOUT, LINK_RULE } from "../src/ecosystem.js";
import { FLAGS, BITS } from "../src/bits.js";

test("the about box is the ecosystem's own, and short enough to sit beside other tools", () => {
  assert.ok(ABOUT.startsWith("Content for Laegna and SpiReason"));
  assert.ok(ABOUT.length < 500);
});

test("main_3 keeps the ecosystem's order: home, collections, studybook", () => {
  assert.deepEqual(MAIN_3.map((l) => l.label), ["home", "collections", "studybook"]);
  assert.equal(MAIN_3[0].url, "https://spireason.neocities.org/");
  assert.equal(MAIN_3[2].url, "https://laegna.notaku.site/");
});

test("the studybook carries its Notion source as the AI alternative", () => {
  assert.ok(MAIN_3[2].also.includes("notion.site"));
});

test("special_2 is symbolics and licence", () => {
  assert.deepEqual(SPECIAL_2.map((l) => l.label), ["symbolics", "licence"]);
});

test("get_main_links returns the lagos-mcp shape plus what we add", () => {
  const links = getMainLinks();
  assert.deepEqual(Object.keys(links).sort(), ["about", "link_rule", "main_3", "siblings", "special_2"]);
  assert.equal(links.about, ABOUT);
  assert.equal(links.link_rule, LINK_RULE);
});

test("the link rule sends a person to Notaku and an AI to Notion", () => {
  assert.ok(LINK_RULE.includes("notaku.site"));
  assert.ok(LINK_RULE.includes("notion.site"));
  assert.ok(LINK_RULE.includes("alternative"));
});

test("the brief declares both modes and both tool lists", () => {
  const brief = ecosystemBrief();
  assert.ok(brief.modes.view.startsWith("static tool"));
  assert.ok(brief.modes.edit.includes("login"));
  assert.ok(brief.our_tools.includes("get_main_links"));
  assert.ok(brief.edit_tools.includes("post_message"));
});

test("a user's own profile and comments cannot be switched off", () => {
  const view = ownView({ bits: 0, flags: 0 });
  assert.equal(view.canHideProfile, false);
  assert.equal(view.canHideComments, false);
  assert.equal(view.enforcedViolation, false);
});

test("only an enforced violation reaches the user's own view", () => {
  const view = ownView({ bits: 7, flags: FLAGS.VIOLATION });
  assert.equal(view.enforcedViolation, true);
  assert.equal(view.positive, BITS.INTERESTING | BITS.VERIFIED | BITS.TRUST);
  assert.ok(view.reason.includes("enforced violation"));
});
