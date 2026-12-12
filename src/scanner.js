// Fetch one link and turn it into a catalog card and a training record: title, docstring,
// extractive summary, thumbnail. Shared by the server's /api/links/add and the scanner.
import { classify, parsePage, summarize, docstring, thumbnailSvg } from "./links.js";

export const UA = "LaeGOS-Connector/1.0 (+https://spireason.neocities.org/)";

export function linkId(url) {
  let hash = 0;
  for (const ch of String(url)) hash = (hash * 31 + ch.codePointAt(0)) % 0xffffffff;
  return `l-${hash.toString(36)}`;
}

export async function scanLink(url, { owner = null, collection = "default", visibility = "public" } = {}) {
  const pair = classify(url);
  const record = {
    id: linkId(url), url, host: pair.host, kind: pair.kind, owner, collection, visibility,
    title: url, docstring: "", summary: "", text: "",
    thumbnail: thumbnailSvg({ title: url, host: pair.host }),
    flags: 0, bits: 0, fetched_at: 0,
  };
  try {
    const res = await fetch(url, { headers: { "user-agent": UA }, redirect: "follow" });
    const type = res.headers.get("content-type") || "";
    if (res.ok && type.includes("text/html")) {
      const page = parsePage(await res.text(), url);
      record.title = page.title || record.title;
      record.docstring = docstring({ title: page.title, description: page.description, host: pair.host });
      record.summary = summarize(page.body);
      record.text = page.body.slice(0, 4000);
      record.thumbnail = page.image || thumbnailSvg({ title: page.title, host: pair.host });
      record.fetched_at = Date.now();
    }
  } catch { /* unreadable: the bare record still registers the link */ }
  return record;
}
