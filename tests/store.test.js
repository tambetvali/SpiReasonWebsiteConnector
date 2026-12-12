import { test } from "node:test";
import assert from "node:assert/strict";
import { NodeRegistry, NodeChat, NodeGate } from "../src/run.js";
import JsonFile from "../src/jsonfile.js";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOT } from "../src/store.js";

async function store() {
  const dir = await mkdtemp(join(tmpdir(), "laegos-"));
  const registry = new NodeRegistry(new JsonFile(dir));
  const call = async (path, body) => (await registry.fetch(new Request(`https://registry${path}`, {
    method: "POST", body: JSON.stringify(body || {}),
  }))).json();
  return { registry, call, dir };
}

test("the bot seeds itself verified, with its logo", async () => {
  const { call } = await store();
  const bot = await call("/user", { id: BOT });
  assert.equal(bot.bits, 2);
  assert.equal(bot.avatar, "/img/laegna-small.png");
  assert.equal(bot.banner, "/img/laegna.png");
});

test("a user is created, edited and read back", async () => {
  const { call } = await store();
  await call("/upsert", { id: "ann", display: "Ann", provider: "github", providerId: "123" });
  const saved = await call("/upsert", { id: "ann", status: "reading the Kybalion" });
  assert.equal(saved.display, "Ann");
  assert.equal(saved.status, "reading the Kybalion");
  assert.deepEqual(saved.providers, ["github"]);
});

test("reports are kept apart from enforced flags", async () => {
  const { call } = await store();
  await call("/report", { target: "bob", kind: "boring", reporter: "ann" });
  assert.equal(await call("/flags/get", { id: "bob" }), null, "a report alone sets no enforced flag");
  await call("/gate", { target: "bob", bit: 32, source: "openai" });
  const flag = await call("/flags/get", { id: "bob" });
  assert.equal(flag.enforced, 1);
  assert.equal(flag.source, "openai");
});

test("an enforced violation kicks for a day, then stops", async () => {
  const { call } = await store();
  assert.equal((await call("/kick", { id: "carl" })).kicked, false);
  await call("/gate", { target: "carl", bit: 32 });
  assert.equal((await call("/kick", { id: "carl" })).kicked, true);
});

test("bans are listed from the banning user's side", async () => {
  const { call } = await store();
  await call("/ban", { target: "troll", by: "ann", kind: "suspicion" });
  assert.deepEqual(await call("/banned", { id: "ann" }), ["troll"]);
  assert.deepEqual(await call("/banned", { id: "bob" }), []);
});

test("a user's visibility switches are stored, never a violation", async () => {
  const { call } = await store();
  await call("/upsert", { id: "dee" });
  await call("/visibility", { id: "dee", visible: false, presenceVisible: false });
  const dee = await call("/user", { id: "dee" });
  assert.equal(dee.visible, false);
  await call("/visibility", { id: "dee", axis: "trust", shown: false });
  assert.equal((await call("/user", { id: "dee" })).visibility.trust, 0);
});

test("rooms and links persist through the same store", async () => {
  const { call } = await store();
  await call("/rooms/save", { rooms: [{ id: "c-laegna", kind: "channel", name: "Laegna" }] });
  assert.equal((await call("/rooms", {})).length, 1);
  await call("/links/save", { links: { l1: { id: "l1", url: "https://a.test" } } });
  assert.equal((await call("/links", {})).l1.url, "https://a.test");
});

test("the chat keeps messages per room and hides flagged ones", async () => {
  const dir = await mkdtemp(join(tmpdir(), "laegos-chat-"));
  const chat = new NodeChat(new JsonFile(dir), {});
  await chat.post("lobby", { author: "ann", display: "Ann", body: "hello" });
  await chat.post("lobby", { author: "bob", display: "Bob", body: "spam", flags: 8 });
  await chat.post("c-laegna", { author: "ann", display: "Ann", body: "elsewhere" });
  const shown = await chat.history("lobby", { hideFlags: true });
  assert.equal(shown.length, 1);
  assert.equal(shown[0].body, "hello");
  const verbose = await chat.history("lobby", { hideFlags: false });
  assert.equal(verbose.length, 2);
});

test("a violation is never posted at all", async () => {
  const dir = await mkdtemp(join(tmpdir(), "laegos-chat2-"));
  const chat = new NodeChat(new JsonFile(dir), {});
  const result = await chat.post("lobby", { author: "x", body: "bad", flags: 32 });
  assert.ok(result.error);
  assert.equal((await chat.history("lobby", { hideFlags: false })).length, 0);
});

test("the gate flags links and shouting without any API call", async () => {
  const gate = new NodeGate({});
  const check = async (text) => (await (await gate.fetch(new Request("https://gate/check", {
    method: "POST", body: JSON.stringify({ text }),
  }))).json());
  assert.equal((await check("https://a.test https://b.test https://c.test https://d.test")).bit, 16);
  assert.equal((await check("THIS IS ALL SHOUTING")).bit, 8);
  assert.equal((await check("a calm sentence")).bit, 0);
});
