import test from "node:test";
import assert from "node:assert/strict";
import { words, indexRecord, searchRecords, progress, archiveChunks, splitArchived, ARCHIVE_AFTER } from "../src/catalog.js";

const page = (id, title, summary, text = "") => ({
  id, url: `https://x.test/${id}`, host: "x.test", title, summary, text, docstring: "", fetched_at: 1,
});

test("words drops the words that carry no meaning", () => {
  assert.deepEqual(words("The trigram of the Earth"), ["trigram", "earth"]);
});

test("search finds a word inside the text, not only in the summary", () => {
  const records = [page("a", "Notes", "A short summary.", "here I talk about yarrow stalks"),
                   page("b", "Other", "Nothing to see.", "unrelated words")];
  const found = searchRecords(records, "yarrow");
  assert.equal(found.length, 1);
  assert.equal(found[0].id, "a");
});

test("search by the summary works too", () => {
  const records = [page("a", "Notes", "An explanation of the moving lines.")];
  assert.equal(searchRecords(records, "moving lines")[0].id, "a");
});

test("two words must both be found", () => {
  const records = [page("a", "Notes", "yarrow", "nothing else here"), page("b", "More", "yarrow stalks")];
  const found = searchRecords(records, "yarrow stalks");
  assert.deepEqual(found.map((r) => r.id), ["b"]);
});

test("the record that has the word in its head ranks first", () => {
  const records = [page("deep", "Deep", "a long text", "x".repeat(20) + " trigram"), page("head", "Trigram notes", "clean")];
  assert.equal(searchRecords(records, "trigram")[0].id, "head");
});

test("progress counts what is registered, summarized and pending", () => {
  const p = progress([{ summary: "s" }, { summary: "" }, { state: "failed" }]);
  assert.deepEqual(p, { total: 3, summarized: 1, pending: 1, failed: 1 });
});

test("the index of a record holds every word once", () => {
  const idx = indexRecord(page("a", "Earth Earth", "earth and heaven"));
  assert.equal(idx.filter((w) => w === "earth").length, 1);
  assert.ok(idx.includes("heaven"));
});

test("messages older than a day leave the live room", () => {
  const now = Date.now();
  const { live, archived } = splitArchived([
    { id: "new", createdAt: now - 1000 },
    { id: "old", createdAt: now - ARCHIVE_AFTER - 1000 },
  ], now);
  assert.deepEqual(live.map((m) => m.id), ["new"]);
  assert.deepEqual(archived.map((m) => m.id), ["old"]);
});

test("the archive is cut into chunks by room and day", () => {
  const now = Date.now();
  const old = Array.from({ length: 120 }, (_, i) => ({ id: `m${i}`, room: "lobby", createdAt: now - 2 * 86400e3 + i * 1000, body: "x" }));
  const chunks = archiveChunks(old, 50);
  assert.deepEqual(chunks.map((c) => c.count), [20, 50, 50]);
  assert.equal(chunks[0].messages.length, 20);
});
