import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ROOM_KINDS, roomId, canReadRoom, canWriteRoom, canCreateRoom,
  presentLinks, linkBits, trainingRecord, rankUsers, visibleUser,
} from "../src/store.js";
import { BITS, FLAGS } from "../src/bits.js";

const bot = { id: "laegna-spireason-bot", bits: 2 };

test("room ids are stable and readable", () => {
  assert.equal(roomId("channel", "Laegna Notes"), "c-laegna-notes");
  assert.equal(roomId("topic", "First Post", "c-laegna"), "c-laegna/t-first-post");
  assert.equal(roomId("private", "ann and bob"), "p-ann-and-bob");
  assert.equal(roomId("channel", "!!!"), "");
});

test("public, channel and topic rooms are readable by anyone; private only by its members", () => {
  assert.equal(canReadRoom({ kind: "public" }, null), true);
  assert.equal(canReadRoom({ kind: "channel" }, null), true);
  assert.equal(canReadRoom({ kind: "topic", parent: "c-x" }, null), true);
  assert.equal(canReadRoom({ kind: "private", owner: "ann", members: ["ann"] }, null), false);
  assert.equal(canReadRoom({ kind: "private", owner: "ann", members: ["ann"] }, "ann"), true);
  assert.equal(canReadRoom({ kind: "private", owner: "ann", members: ["ann"] }, "bob"), false);
});

test("writing needs a signed-in user, and a locked room only lets its owner in", () => {
  assert.equal(canWriteRoom({ kind: "public", locked: 0 }, null), true);
  assert.equal(canWriteRoom({ kind: "channel", locked: 0 }, null), false);
  assert.equal(canWriteRoom({ kind: "channel", locked: 0 }, { id: "ann" }), true);
  assert.equal(canWriteRoom({ kind: "channel", locked: 1 }, { id: "ann" }), false);
  assert.equal(canWriteRoom({ kind: "channel", locked: 1, owner: "ann" }, { id: "ann" }), true);
});

test("anyone signed in may create a channel, a topic or a private chat", () => {
  assert.equal(canCreateRoom({ id: "ann" }, "channel"), true);
  assert.equal(canCreateRoom({ id: "ann" }, "topic"), true);
  assert.equal(canCreateRoom({ id: "ann" }, "private"), true);
  assert.equal(canCreateRoom({ id: "ann" }, "public"), false);
  assert.equal(canCreateRoom(null, "channel"), false);
  assert.ok(ROOM_KINDS.includes("topic"));
});

test("a boring link stays hidden unless Verbose View is on", () => {
  const link = { id: "l1", url: "https://a.test", flags: FLAGS.BORING, owner: "ann", visibility: "public" };
  assert.equal(presentLinks([link], { verbose: false }).length, 0);
  assert.equal(presentLinks([link], { verbose: true }).length, 1);
});

test("a suspicious link is shown only to someone who trusts its author", () => {
  const link = { id: "l2", url: "https://b.test", flags: FLAGS.SUSPICIOUS, owner: "ann", visibility: "public" };
  assert.equal(presentLinks([link], { trustedAuthors: [] }).length, 0);
  assert.equal(presentLinks([link], { trustedAuthors: ["ann"] }).length, 1);
});

test("a violation link is never shown", () => {
  const link = { id: "l3", url: "https://c.test", flags: FLAGS.VIOLATION, owner: "ann", visibility: "public" };
  assert.equal(presentLinks([link], { verbose: true, trustedAuthors: ["ann"] }).length, 0);
});

test("links from a trusted author carry the trust bit", () => {
  assert.equal(linkBits({ bits: 0 }, { authorBits: BITS.TRUST }), BITS.TRUST);
  assert.equal(linkBits({ bits: BITS.INTERESTING }, { authorBits: BITS.TRUST }), BITS.TRUST | BITS.INTERESTING);
});

test("the training record keeps the Notion/Notaku pairing", () => {
  const record = trainingRecord({
    id: "l4", url: "https://laegna.notion.site/page", forHuman: "https://laegna.notaku.site/page",
    forAi: "https://laegna.notion.site/page", alternate: "https://laegna.notaku.site/page",
    title: "Laegna", summary: "Text.", host: "laegna.notion.site",
  });
  assert.equal(record.kind, "notion-source");
  assert.equal(record.forAi, "https://laegna.notion.site/page");
  assert.equal(record.forHuman, "https://laegna.notaku.site/page");
  assert.equal(record.userAlternative, "https://laegna.notaku.site/page");
});

test("the catalog keeps its trust-first order", () => {
  const users = [{ id: "a", bits: 1 }, { id: "b", bits: 4 }, { id: "c", bits: 2 }];
  assert.deepEqual(rankUsers(users, { direction: "asc" }).map((u) => u.id), ["b", "c", "a"]);
});

test("the bot shows as suggested and keeps its verification by default", () => {
  const shown = visibleUser({ ...bot, bits: 2, bot_suggested: 1 });
  assert.equal(shown.botSuggested, true);
  assert.equal(shown.positive, BITS.VERIFIED);
  assert.equal(shown.hexagram.number, 7); // the bot is Verified: lower trigram Water, no flags above
});
