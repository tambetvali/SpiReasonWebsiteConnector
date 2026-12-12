import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractLinks, classify, resolvePairing, parsePage, summarize, docstring,
  thumbnailSvg, initials, escapeXml, sortLinks,
} from "../src/links.js";

test("links are pulled out of a message, deduplicated and trimmed", () => {
  const links = extractLinks("Look at https://a.test/x. And https://a.test/x again, plus https://b.test/y!");
  assert.deepEqual(links.map((l) => l.url), ["https://a.test/x", "https://b.test/y"]);
  assert.deepEqual(links.map((l) => l.host), ["a.test", "b.test"]);
});

test("only http and https are links", () => {
  assert.equal(extractLinks("mailto:me@example.com and ftp://x.test").length, 0);
});

test("Notion is the source, Notaku is the reader copy", () => {
  assert.equal(classify("https://laegna.notion.site/abc").kind, "notion-source");
  assert.equal(classify("https://laegna.notaku.site/abc").kind, "notaku-reader");
  assert.equal(classify("https://spireason.neocities.org/").kind, "web");
  assert.equal(classify("https://laegna.notion.site/abc").preferFor, "ai");
  assert.equal(classify("https://laegna.notaku.site/abc").preferFor, "human");
});

test("a paired page gives the human the reader link and the AI the source link", () => {
  const known = [{ host: "laegna.notaku.site", kind: "notaku-reader", url: "https://laegna.notaku.site/abc" }];
  const paired = resolvePairing("https://laegna.notion.site/abc", known);
  assert.equal(paired.forAi, "https://laegna.notion.site/abc");
  assert.equal(paired.forHuman, "https://laegna.notaku.site/abc");
  assert.equal(paired.alternate, "https://laegna.notaku.site/abc");
});

test("an unpaired link is left alone", () => {
  const alone = resolvePairing("https://spireason.neocities.org/", []);
  assert.equal(alone.forHuman, undefined);
  assert.equal(alone.kind, "web");
});

test("a page is read into title, description, image and body", () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="LaeGna &amp; SpiReason">
    <meta name="description" content="A reading of the Kybalion.">
    <meta property="og:image" content="https://cdn.test/og.png">
    </head><body><script>var x = 1;</script><h1>Hello</h1><p>One sentence that is long enough to be counted here.</p></body></html>`;
  const page = parsePage(html, "https://a.test/");
  assert.equal(page.title, "LaeGna & SpiReason");
  assert.equal(page.description, "A reading of the Kybalion.");
  assert.equal(page.image, "https://cdn.test/og.png");
  assert.ok(page.body.includes("One sentence"));
  assert.ok(!page.body.includes("var x"), "scripts are stripped");
});

test("a page with no metadata still gets a title from the host", () => {
  const page = parsePage("<html><body>nothing</body></html>", "https://quiet.test/page");
  assert.equal(page.title, "quiet.test");
});

test("the summary is the page's own sentences, never new ones", () => {
  const body = "First sentence is here and it is quite long enough. Second sentence also is long enough to be kept. Third one too, and it carries on. Fourth.";
  const summary = summarize(body, { sentences: 2 });
  assert.ok(summary.startsWith("First sentence"));
  assert.ok(!summary.includes("Fourth"));
});

test("an empty page summarizes to nothing", () => {
  assert.equal(summarize(""), "");
});

test("the docstring is one line, and falls back to the title", () => {
  assert.equal(docstring({ title: "T", description: "A short line.", host: "a.test" }), "A short line.");
  assert.equal(docstring({ title: "Title", description: "", host: "a.test" }), "Title — a.test");
  const long = docstring({ title: "T", description: "x".repeat(400), host: "a.test" });
  assert.ok(long.length <= 160);
});

test("the thumbnail is an SVG drawn from the name, with no network call", () => {
  const svg = thumbnailSvg({ title: "Laegna SpiReason", host: "spireason.neocities.org" });
  assert.ok(svg.startsWith("<svg"));
  assert.ok(svg.includes("LS"));
  assert.ok(svg.includes("Laegna SpiReason"));
  assert.ok(!svg.includes("<script"));
});

test("initials and xml escaping are safe", () => {
  assert.equal(initials("Laegna SpiReason", "x"), "LS");
  assert.equal(initials("", "a.test"), "A");
  assert.equal(escapeXml('<a & "b">'), "&lt;a &amp; &quot;b&quot;&gt;");
});

test("links sort by trust first, either direction", () => {
  const links = [
    { url: "https://1", bits: 0 },
    { url: "https://2", bits: 4 },
    { url: "https://3", bits: 1 },
  ];
  // Larger-first: the strongest link comes first.
  assert.deepEqual(sortLinks(links, { direction: "asc" }).map((l) => l.url), ["https://2", "https://3", "https://1"]);
  // Smaller-first: the same list backwards.
  assert.deepEqual(sortLinks(links, { direction: "desc" }).map((l) => l.url), ["https://1", "https://3", "https://2"]);
});
