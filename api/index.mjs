// Vercel entry: one serverless function answering every route the connector has.
// Vercel's disk is read-only and shared by no one, so state lives in Postgres (DATABASE_URL) or —
// for a demo — in memory. The real site is the Cloudflare Worker, whose Durable Objects keep it.
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryCollection, NodeRegistry, NodeChat, NodeGate, createApp } from "../src/run.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, "..", "public");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
  ".ico": "image/x-icon", ".webp": "image/webp",
};
const ALIASES = { "/": "index.html", "/chat": "chat.html", "/embed": "embed.html", "/embed/": "embed.html" };

// One set of objects per warm function instance: cheap, and enough for a demo deployment.
let cached = null;
async function app(env) {
  if (cached) return cached;
  const col = new MemoryCollection();
  const registry = new NodeRegistry(col);
  const chat = new NodeChat(col, env);
  const gate = new NodeGate(env);
  const runtimeEnv = {
    ...env,
    REGISTRY: { idFromName: () => "registry", get: () => registry },
    CHAT: { idFromName: (name) => name, get: () => chat },
    SPAM: { idFromName: () => "gate", get: () => gate },
  };
  cached = createApp(runtimeEnv);
  return cached;
}

async function serveStatic(pathname) {
  const rel = ALIASES[pathname] || pathname.replace(/^\//, "");
  const path = join(PUBLIC, rel);
  if (!path.startsWith(PUBLIC) || !existsSync(path)) return null;
  const ext = path.slice(path.lastIndexOf("."));
  return new Response(await readFile(path), {
    headers: { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": "public, max-age=300" },
  });
}

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host || "localhost"}`);
  if (req.method === "GET" || req.method === "HEAD") {
    const file = await serveStatic(url.pathname);
    if (file) {
      res.statusCode = file.status;
      file.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await file.arrayBuffer()));
      return;
    }
  }
  const request = new Request(url.toString(), {
    method: req.method,
    headers: req.headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : req,
    duplex: "half",
  });
  const response = await (await app(process.env)).fetch(request);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}
