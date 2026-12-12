// Link scan for the training pipeline: walk the sources, register every new link, and let
// the store fetch, summarize and thumbnail it. Run it on a schedule (Render cron job):
//
//   node scripts/scan_links.js                     # scan the configured sources
//   node scripts/scan_links.js https://example.com # scan one page
//
// Sources come from SOURCES (comma separated) and default to the SpiReason sites.
import { openStore } from "./lib_store.js";

const DEFAULT_SOURCES = [
  "https://spireason.neocities.org/",
  "https://laegna.notaku.site/",
  "https://github.com/tambetvali/SpiReasonChristmas2026",
];

const MAX_PER_RUN = Number(process.env.MAX_PER_RUN || 25);

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ""; }
}

async function main() {
  const { registry } = await openStore();
  const sources = (process.argv.slice(2).length ? process.argv.slice(2)
    : (process.env.SOURCES || DEFAULT_SOURCES.join(",")).split(",")).map((s) => s.trim()).filter(Boolean);

  const links = await registry.json("/links", {});
  const known = new Set(Object.values(links).map((l) => l.url));
  let added = 0;

  for (const source of sources) {
    console.log(`[scan] ${source}`);
    let html = "";
    try {
      const res = await fetch(source, { headers: { "user-agent": "LaeGOS-Connector/1.0" } });
      if (!res.ok) { console.log(`  ! ${res.status}`); continue; }
      html = await res.text();
    } catch (err) {
      console.log(`  ! ${err.message}`);
      continue;
    }
    const found = [...html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)].map((m) => m[1])
      .filter((u) => !/\.(css|js|png|jpg|jpeg|gif|svg|ico|woff2?)$/i.test(u))
      .filter((u) => hostOf(u) === hostOf(source) || /notaku\.site|notion\.so|neocities\.org/.test(u));
    const fresh = [...new Set(found)].filter((u) => !known.has(u));
    console.log(`  ${found.length} links, ${fresh.length} new`);
    for (const url of fresh.slice(0, MAX_PER_RUN)) {
      const record = await registry.scan(url, { owner: "laegna-spireason-bot", collection: hostOf(source) });
      known.add(url);
      added += 1;
      console.log(`  + ${record.title} <${url}>`);
    }
  }
  console.log(`[scan] done: ${added} links registered`);
}

main().catch((err) => { console.error(err); process.exit(1); });
