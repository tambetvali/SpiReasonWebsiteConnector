// The link scanner: pull links out of text, register them, fetch them, summarize them and
// draw a thumbnail from the page's own mark.
//
// It is the "slowly, over time" half of the training pipeline: every page it reads becomes
// one record in the dataset the Hugging Face bot learns from, and one card in the catalog.
// Nothing here calls a paid model — the summary is extractive and the thumbnail is drawn in
// SVG — so it can run as often as you like at no cost.
import { FLAGS, BITS } from "./bits.js";

export const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/gi;

export function extractLinks(text) {
  const found = String(text || "").match(URL_RE) || [];
  const seen = new Set();
  const out = [];
  for (const raw of found) {
    const url = raw.replace(/[.,;:!?]+$/, "");
    let parsed;
    try { parsed = new URL(url); } catch { continue; }
    if (!/^https?:$/.test(parsed.protocol)) continue;
    const key = parsed.href;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ url: key, host: parsed.hostname.replace(/^www\./, "") });
  }
  return out;
}

// A page about the same site's own story is the one we must never rewrite: Notion holds the
// source of truth, Notaku is the reader-facing copy. A human gets the Notaku link, an AI
// gets the Notion link, and the AI is told the Notaku one exists as the user's alternative.
export function classify(url) {
  const host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
  const source = /(^|\.)notion\.(so|site)$/.test(host);
  const reader = /(^|\.)notaku\.site$/.test(host);
  return {
    host,
    kind: source ? "notion-source" : reader ? "notaku-reader" : "web",
    preferFor: source ? "ai" : reader ? "human" : "both",
  };
}

// Swap a reader link for its source link when one is known, and say what was done.
export function resolvePairing(url, known = []) {
  const me = classify(url);
  if (me.kind === "web") return { url, kind: "web", alternate: null };
  // The pair shares the site's own name (laegna.notion.site ↔ laegna.notaku.site), not the host.
  const label = (h) => String(h || "").split(".")[0];
  const match = known.find((k) => label(k.host) === label(me.host) && k.kind !== me.kind);
  if (!match) return { url, kind: me.kind, alternate: null };
  const forHuman = me.kind === "notaku-reader" ? url : match.url;
  const forAi = me.kind === "notion-source" ? url : match.url;
  return { url, kind: me.kind, alternate: match.url, forHuman, forAi };
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
  return decodeEntities(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ").trim();
}

function meta(html, names) {
  for (const name of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']*)["']`, "i");
    const alt = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${name}["']`, "i");
    const hit = html.match(re) || html.match(alt);
    if (hit) return decodeEntities(hit[1]);
  }
  return "";
}

export function parsePage(html, url) {
  const titleTag = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || "";
  const title = decodeEntities(meta(html, ["og:title", "twitter:title"]) || titleTag || h1).trim()
    || (() => { try { return new URL(url).hostname; } catch { return url; } })();
  const description = meta(html, ["og:description", "description", "twitter:description"]).trim();
  const image = meta(html, ["og:image", "twitter:image", "image_src"]);
  const body = stripTags(html).slice(0, 20000);
  return { title, description, image, body };
}

// Extractive summary: the first sentences that carry the page's own words. Cheap, honest,
// and it never invents a claim the page does not make.
export function summarize(text, { sentences = 3, maxChars = 420 } = {}) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const parts = clean.split(/(?<=[.!?])\s+(?=[A-Z0-9“"'(])/).filter((s) => s.length > 30);
  const picked = [];
  let length = 0;
  for (const sentence of parts) {
    if (picked.length >= sentences) break;
    if (length + sentence.length > maxChars && picked.length) break;
    picked.push(sentence.trim());
    length += sentence.length + 1;
  }
  if (!picked.length) return clean.slice(0, maxChars);
  return picked.join(" ");
}

// A short docstring: the one line that explains what the link is for.
export function docstring({ title, description, host }) {
  const line = (description || "").trim();
  if (line) return line.length > 160 ? `${line.slice(0, 157)}…` : line;
  return `${title || host} — ${host}`;
}

// Thumbnail: the page's own og:image when it has one, else a drawn mark from its initials
// and a colour taken from its name. No network call, no image model, no cost.
export function initials(title, host) {
  const words = String(title || host || "?").split(/[\s\-_·|:]+/).filter(Boolean);
  const letters = words.slice(0, 2).map((w) => w[0]).join("").toUpperCase()
    || String(host || "?").slice(0, 1).toUpperCase();
  return (letters || (host || "?").slice(0, 2)).slice(0, 2);
}

export function hueOf(text) {
  let h = 0;
  for (const ch of String(text || "")) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

export function thumbnailSvg({ title, host }) {
  const hue = hueOf(host || title);
  const text = initials(title, host);
  const label = decodeEntities(String(title || host || "").slice(0, 34));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" role="img" aria-label="${escapeXml(label)}">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`
    + `<stop offset="0" stop-color="hsl(${hue} 55% 22%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 60% 38%)"/>`
    + `</linearGradient></defs>`
    + `<rect width="320" height="180" fill="url(#g)"/>`
    + `<circle cx="160" cy="72" r="38" fill="none" stroke="hsl(${(hue + 180) % 360} 70% 70%)" stroke-width="2"/>`
    + `<text x="160" y="86" text-anchor="middle" font-family="Georgia,serif" font-size="34" fill="#f2e6c8">${escapeXml(text)}</text>`
    + `<text x="160" y="140" text-anchor="middle" font-family="Georgia,serif" font-size="13" fill="#f2e6c8" opacity="0.85">${escapeXml(label)}</text>`
    + `</svg>`;
}

export function escapeXml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
}

// Trust decides whether a link is shown at all. Boring is not malicious, so it is only
// hidden until "Verbose View" is on; suspicious is hidden unless the viewer trusts the
// author; a violation from anyone the viewer does not trust is never shown.
export function linkVisibility(link, { viewerBits = 0, authorBits = 0, verbose = false } = {}) {
  const flags = Number(link.flags || 0);
  const trustedAuthor = Boolean(authorBits & BITS.TRUST);
  if (flags & FLAGS.VIOLATION) return { visible: false, why: "violation" };
  if (flags & FLAGS.SUSPICIOUS) return { visible: trustedAuthor || verbose, why: "suspicious" };
  if (flags & FLAGS.BORING) return { visible: Boolean(verbose), why: "boring" };
  if (link.visibility === "private") return { visible: false, why: "private" };
  if (link.visibility === "trusted" && !trustedAuthor) return { visible: false, why: "trusted-only" };
  return { visible: true, why: "ok" };
}

export function sortLinks(links, { axis = "strength", direction = "asc" } = {}) {
  const weight = (l) => {
    const bits = Number(l.bits || 0) & 7; // the positive side only: flags never rank a link
    if (axis === "trust") return (bits & BITS.TRUST) ? 4 : 0;
    if (axis === "verified") return (bits & BITS.VERIFIED) ? 2 : 0;
    if (axis === "interesting") return (bits & BITS.INTERESTING) ? 1 : 0;
    return ((bits & BITS.TRUST) ? 4 : 0) + ((bits & BITS.VERIFIED) ? 2 : 0) + ((bits & BITS.INTERESTING) ? 1 : 0);
  };
  // Larger-first (ascending) puts the strongest first; smaller-first is the same list reversed.
  const sign = direction === "desc" ? 1 : -1;
  return [...links].sort((a, b) => sign * (weight(a) - weight(b)) || String(a.url).localeCompare(String(b.url)));
}
