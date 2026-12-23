import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeRoom, roomTitle, isReserved, validRoomName, OFFICIAL } from "../src/rooms.js";

test("the prefix metacosmos/ is dropped from the official rooms only", () => {
  assert.equal(normalizeRoom("metacosmos/laegna"), "laegna");
  assert.equal(normalizeRoom("Metacosmos/Cosmos"), "cosmos");
  assert.equal(normalizeRoom("metacosmos/jokes"), "metacosmos/jokes");
  assert.equal(normalizeRoom("metacosmos"), "metacosmos");
  assert.equal(normalizeRoom(""), "lobby");
  assert.equal(normalizeRoom(undefined), "lobby");
});
test("official names and reserved words", () => {
  for (const n of ["laegna", "spireason", "classic", "cosmos", "metacosmos", "coffee", "metabot", "admin"]) assert.equal(isReserved(n), true, n);
  assert.equal(isReserved("jane"), false);
  assert.equal(roomTitle("lobby"), "Coffee");
  assert.equal(roomTitle("spireason"), "Coffee SpiReason");
  assert.equal(roomTitle("jane/maths"), "jane/maths");
  assert.ok(OFFICIAL.metacosmos);
});
test("room names", () => {
  assert.equal(validRoomName("mathematics"), true);
  assert.equal(validRoomName("jane/maths"), true);
  assert.equal(validRoomName("a"), false);
  assert.equal(validRoomName("Jane/Maths"), false);
  assert.equal(validRoomName("a/b/c"), false);
});
