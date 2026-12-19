import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAudience, canSee, audienceOf } from "../src/audience.js";

test("a plain mention is not a whisper", () => {
  const a = parseAudience("hello @anna how are you");
  assert.equal(a.private, false); assert.equal(a.text, "hello @anna how are you"); assert.equal(audienceOf(a), null);
});
test("whisper tags, together or apart, at the beginning or the end", () => {
  assert.deepEqual(parseAudience("@anna&whisper @bob&whisper secret").to, ["anna", "bob"]);
  assert.deepEqual(parseAudience("@anna@bob&whisper secret").to, ["anna", "bob"]);
  assert.equal(parseAudience("secret @anna&whisper").text, "secret");
  assert.equal(parseAudience("secret @anna&whisper").private, true);
});
test("directives in the middle of a sentence are only words", () => {
  const a = parseAudience("I said @anna&whisper to nobody");
  assert.equal(a.private, false); assert.equal(a.text, "I said @anna&whisper to nobody");
});
test("the prefix is what carries over to the next draft", () => {
  assert.equal(parseAudience("@anna&whisper @bob&avoid hello there").prefix, "@anna&whisper @bob&avoid");
  assert.equal(parseAudience("hello @anna&whisper").prefix, "");
});
test("who sees what", () => {
  const m = { author: "w@x", room: "lobby" };
  const priv = audienceOf(parseAudience("@anna&whisper hi"));
  assert.equal(canSee(m, "w@x", "writer", priv), true);      // the author
  assert.equal(canSee(m, "a@x", "anna", priv), true);        // named
  assert.equal(canSee(m, "c@x", "carl", priv), false);       // everybody else
  assert.equal(canSee(m, null, "", priv), false);            // a visitor
  const avoid = audienceOf(parseAudience("@carl&avoid hi"));
  assert.equal(canSee(m, "c@x", "carl", avoid), false);
  assert.equal(canSee(m, "a@x", "anna", avoid), true);
  assert.equal(canSee(m, null, "", avoid), true);
});
test("a bare whisper in a personal channel is for its owner", () => {
  const priv = audienceOf(parseAudience("&whisper hello"));
  const m = { author: "w@x", room: "alice/notes" };
  assert.equal(canSee(m, "a@x", "alice", priv), true);
  assert.equal(canSee(m, "c@x", "carl", priv), false);
});
