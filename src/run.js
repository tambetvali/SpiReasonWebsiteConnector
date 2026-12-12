// Node hosting for the same four faces (Render, Fly, a laptop): one process, no Durable
// Objects. The web layer in `src/index.js` asks `env.REGISTRY`/`env.CHAT`/`env.SPAM` for
// objects with a `fetch`; here those are plain classes with the same routes, backed by a
// store. That keeps one implementation of the rules and two ways to run it.
//
//   DATABASE_URL   postgres://…        (Render Postgres, Neon, Supabase)
//   MONGODB_URI    mongodb+srv://…     (MongoDB Atlas) — the store that survives restarts; wins over
//   MONGODB_DB     laegos              the database name inside Atlas
//   MONGODB_CERT   -----BEGIN CERT…    optional: the cluster's CA certificate (PEM or base64)
//   DATABASE_URL   postgres://…        used when MONGODB_URI is absent
//   STORE_DIR      ./data              (no database configured: JSON files on disk)
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BOT, BOT_NAME, newId, now, visibleUser } from "./store.js";
import { FLAGS, BITS, OWNER_EMAIL } from "./bits.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, "..", "public");

// ---------------------------------------------------------------- persistence

class JsonFile {
  constructor(dir) { this.dir = dir; this.cache = new Map(); }
  async read(name, fallback) {
    if (this.cache.has(name)) return this.cache.get(name);
    const path = join(this.dir, `${name}.json`);
    let value = fallback;
    if (existsSync(path)) {
      try { value = JSON.parse(await readFile(path, "utf8")); } catch { value = fallback; }
    }
    this.cache.set(name, value);
    return value;
  }
  async write(name, value) {
    this.cache.set(name, value);
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, `${name}.json`), JSON.stringify(value));
  }
}

// Postgres and Mongo keep whole collections as JSON documents: the schema is small and the
// free tiers are happier with few wide rows than with many narrow ones.
class PgCollection {
  constructor(pool) { this.pool = pool; }
  async read(name, fallback) {
    await this.pool.query("CREATE TABLE IF NOT EXISTS kv (k text primary key, v jsonb not null)");
    const res = await this.pool.query("SELECT v FROM kv WHERE k = $1", [name]);
    return res.rows.length ? res.rows[0].v : fallback;
  }
  async write(name, value) {
    await this.pool.query("CREATE TABLE IF NOT EXISTS kv (k text primary key, v jsonb not null)");
    await this.pool.query(
      "INSERT INTO kv (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = excluded.v",
      [name, JSON.stringify(value)],
    );
  }
}

class MongoCollection {
  constructor(db) { this.db = db; }
  async read(name, fallback) {
    const doc = await this.db.collection("kv").findOne({ _id: name });
    return doc ? doc.v : fallback;
  }
  async write(name, value) {
    await this.db.collection("kv").updateOne({ _id: name }, { $set: { v: value, updatedAt: new Date() } }, { upsert: true });
  }
}

// A database is the difference between a demo and a site: with one, chats, registered pages and
// profiles survive a restart, a redeploy and a cold start. Atlas is the free one that never expires.
export async function openCollection(env) {
  if (env.MONGODB_URI) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 4 });
    console.log("[store] postgres");
    return new PgCollection(pool);
  }
  if (env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 4 });
    console.log("[store] postgres");
    return new PgCollection(pool);
  }
  console.log("[store] json files in", env.STORE_DIR || "./data");
  return new JsonFile(env.STORE_DIR || "./data");
}

// ---------------------------------------------------------------- the registry

// "https://registry/gate" -> "/gate"; "https://registry" -> "/". One route name for both hosts.
function routeName(request, ...prefixes) {
  // A route name ("/user") is passed as is: only a real address has a scheme to parse. A plain object
  // with a `url` field is the Node host's own shape and is treated the same way.
  if (typeof request === "string") return request;
  const url = String(request.url || "");
  let path = url.includes("://") ? (new URL(url).pathname || "/") : url || "/";
  for (const prefix of prefixes) {
    const head = `/${prefix}`;
    if (path === head) return "/";
    if (path.startsWith(head + "/")) return path.slice(head.length);
  }
  return path;
}

// A collection that lives only as long as the process: the right store for a serverless
// deployment with no disk, and for a preview.
export class MemoryCollection {
  constructor() { this.data = new Map(); }
  async read(name, fallback) { return this.data.has(name) ? this.data.get(name) : fallback; }
  async write(name, value) { this.data.set(name, value); }
}

export class NodeRegistry {
  constructor(col) { this.col = col; this.ready = this.seed(); }

  async seed() {
    const users = await this.col.read("users", {});
    if (!users[BOT]) {
      users[BOT] = {
        id: BOT, handle: "laegna-bot", display: BOT_NAME,
        bio: "Universally verified reference identity of LaeGOS Connector.",
        avatar: "/img/laegna-small.png", banner: "/img/laegna.png",
        providers: {}, bits: 2, bot_suggested: 1, status: "", visible: 1,
        presence_visible: 1, chat_enabled: 1,
        visibility: { trust: 1, verified: 1, interesting: 1 },
        hidden_flags: 0, created_at: now(), last_seen: 0,
      };
      await this.col.write("users", users);
    }
  }

  async users() {
    await this.ready;
    const users = await this.col.read("users", {});
    const owner = users[OWNER_EMAIL];
    if (owner && (Number(owner.bits) & BITS.VERIFIED) === 0) {
      owner.bits = (Number(owner.bits) & 7) | BITS.VERIFIED;   // the crown is not a vote: it stands
      await this.col.write("users", users);
    }
    return users;
  }
  async saveUsers(users) { await this.col.write("users", users); }

  async fetch(request) {
    // A route name, not a URL: scripts and the web layer pass "/user" and friends.
    const path = typeof request === "string" ? request : routeName(request, "registry");
    const body = request && request.method === "POST" ? await request.json().catch(() => ({})) : {};
    switch (path) {
      case "/ensure-bot": return this.json({ ok: true });
      // The stand-in keeps sign-in links in its own file, the way the deployment keeps them in SQL.
      case "/link/save": {
        const data = await this.col.read("links", {});
        const token = String(body.token || "");
        const email = String(body.email || "").toLowerCase();
        if (!token || !email) return this.json({ error: "token and email are required" }, 400);
        const at = Date.now();
        for (const [k, v] of Object.entries(data)) if (at - Number(v.at || 0) > 3600 * 1000) delete data[k];
        data[token] = { email, at: Number(body.at) || at };
        await this.col.write("links", data);
        return this.json({ ok: true });
      }
      case "/link/take": {
        const data = await this.col.read("links", {});
        const token = String(body.token || "");
        const row = data[token] || null;
        if (row) { delete data[token]; await this.col.write("links", data); }
        return this.json(row ? { email: row.email, at: row.at } : { email: "" });
      }
      case "/user": {
        const users = await this.users();
        const user = users[body.id];
        return this.json(user ? this.publicUser(user) : null);
      }
      case "/upsert": {
        const users = await this.users();
        const id = body.id;
        if (!id) return this.json({ error: "id required" }, 400);
        const user = users[id] || {
          id, handle: id, display: body.display || id, bio: "", avatar: body.avatar || "",
          banner: body.banner || "", providers: {}, bits: 0, bot_suggested: 1, status: "",
          visible: 1, presence_visible: 1, chat_enabled: 1,
          visibility: { trust: 1, verified: 1, interesting: 1 }, hidden_flags: 0,
          created_at: now(), last_seen: 0,
        };
        for (const key of ["display", "bio", "status", "avatar", "banner", "visible", "presence_visible", "chat_enabled"]) {
          if (body[key] !== undefined) user[key] = body[key];
        }
        if (body.provider) user.providers[body.provider] = body.providerId || true;
        if (body.email) user.email = String(body.email).trim().toLowerCase();
        if (user.email === OWNER_EMAIL) user.isOwner = 1;
        if (body.bits !== undefined) user.bits = Number(body.bits) & 7;
        // The owner and the bot carry a crown: verification that no vote can remove.
        if (user.email === OWNER_EMAIL) user.bits = (Number(user.bits) & 7) | BITS.VERIFIED;
        users[id] = user;
        await this.saveUsers(users);
        return this.json(this.publicUser(user));
      }
      case "/list": {
        const users = await this.users();
        const list = Object.values(users).filter((u) => u.visible || body.includeHidden);
        return this.json(list.map((u) => this.publicUser(u, body)));
      }
      // The password hash, kept apart from the user record: a catalog listing can never carry it.
      case "/password/get": {
        const table = await this.col.read("passwd", {});
        const row = table[body.id];
        return this.json({ id: body.id, hash: row ? row.hash : "" });
      }
      case "/password": {
        if (!body.id || !body.hash) return this.json({ error: "id and hash are required" }, 400);
        const table = await this.col.read("passwd", {});
        table[body.id] = { hash: String(body.hash), updated_at: now(), temporary: body.temporary ? 1 : 0 };
        await this.col.write("passwd", table);
        return this.json({ ok: true });
      }
      case "/report": {
        const reports = await this.col.read("reports", []);
        reports.push({ id: newId("r"), target: body.target, reporter: body.reporter || null,
                       kind: body.kind, reason: body.reason || "", at: now() });
        await this.col.write("reports", reports.slice(-5000));
        return this.json({ ok: true });
      }
      case "/gate": {
        const flags = await this.col.read("flags", {});
        const key = body.target;
        const entry = flags[key] || { flags: 0, enforced: 0, hidden: 0, at: 0, source: "gate" };
        entry.flags = Number(entry.flags) | Number(body.bit || FLAGS.VIOLATION);
        entry.enforced = 1; entry.hidden = 0; entry.at = now(); entry.source = body.source || "gate";
        flags[key] = entry;
        await this.col.write("flags", flags);
        return this.json({ ok: true });
      }
      case "/kick": {
        const flags = await this.col.read("flags", {});
        const entry = flags[body.id];
        const kicked = Boolean(entry && entry.enforced && (now() - entry.at) < 86400000);
        return this.json({ kicked, at: entry ? entry.at : 0 });
      }
      case "/banned": {
        const bans = await this.col.read("bans", {});
        const list = Object.entries(bans).filter(([, b]) => b.by === body.id).map(([target]) => target);
        return this.json(list);
      }
      case "/self-verification": {
        const users = await this.users();
        const user = users[body.id];
        if (!user) return this.json({ error: "no such user" }, 404);
        if (body.reset) {
          user.mask = 0;
          if (user.email === OWNER_EMAIL) user.bits = (Number(user.bits) & 7) | BITS.VERIFIED;
        } else {
          // Only verification can be switched off in one's own case, and only from that side.
          user.mask = body.off ? BITS.VERIFIED : 0;
        }
        await this.saveUsers(users);
        return this.json(this.publicUser(user));
      }
      case "/visibility": {
        const users = await this.users();
        const user = users[body.id];
        if (!user) return this.json({ error: "unknown user" }, 404);
        if (body.axis) user.visibility[body.axis] = body.shown ? 1 : 0;
        for (const key of ["visible", "presence_visible", "chat_enabled"]) {
          if (body[key] !== undefined) user[key] = body[key] ? 1 : 0;
        }
        await this.saveUsers(users);
        return this.json(this.publicUser(user));
      }
      case "/hide-flags": {
        const users = await this.users();
        const user = users[body.id];
        if (!user) return this.json({ error: "unknown user" }, 404);
        for (const kind of body.kinds || []) {
          if (kind === "boring") user.hidden_flags |= FLAGS.BORING;
          if (kind === "suspicious") user.hidden_flags |= FLAGS.SUSPICIOUS;
        }
        await this.saveUsers(users);
        return this.json({ ok: true, hidden: user.hidden_flags });
      }
      case "/presence": {
        const users = await this.users();
        const user = users[body.id];
        if (user) { user.last_seen = now(); await this.saveUsers(users); }
        return this.json({ ok: true });
      }
      case "/rooms": {
        const rooms = await this.col.read("rooms", null);
        return this.json(rooms || null);
      }
      case "/rooms/save": {
        await this.col.write("rooms", body.rooms || []);
        return this.json({ ok: true, count: (body.rooms || []).length });
      }
      case "/links": {
        const links = await this.col.read("links", {});
        return this.json(links);
      }
      case "/links/save": {
        await this.col.write("links", body.links || {});
        return this.json({ ok: true });
      }
      case "/flags/get": {
        const flags = await this.col.read("flags", {});
        return this.json(flags[body.id] || null);
      }
      case "/book/save": {
        const books = await this.col.read("books", {});
        const id = body.book.id || newId("b");
        books[id] = { ...body.book, id, owner: body.owner || body.book.owner || null, at: now() };
        await this.col.write("books", books);
        return this.json(books[id]);
      }
      case "/book/get": {
        const books = await this.col.read("books", {});
        return this.json(books[body.id] || null);
      }
      case "/book/list": {
        const books = await this.col.read("books", {});
        return this.json(Object.values(books));
      }
      case "/ban": {
        const bans = await this.col.read("bans", {});
        bans[body.target] = { by: body.by, kind: body.kind || "ban", at: now() };
        await this.col.write("bans", bans);
        return this.json({ ok: true });
      }
      default: return this.json({ error: "unknown route", path }, 404);
    }
  }

  publicUser(user, opts = {}) {
    const view = visibleUser(user, { hideFlags: opts.hideFlags !== false });
    return {
      ...view,
      email: user.email || "", isOwner: Boolean(user.email && user.email === OWNER_EMAIL),
      isBot: user.id === BOT,
      bits: view.bits, botSuggested: Boolean(user.bot_suggested),
      visible: Boolean(user.visible), presenceVisible: Boolean(user.presence_visible),
      chatEnabled: Boolean(user.chat_enabled), visibility: user.visibility,
      hiddenFlags: user.hidden_flags || 0, providers: Object.keys(user.providers || {}),
      lastSeen: user.last_seen || 0, admin: Boolean(user.admin),
    };
  }

  json(data, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  }
}

// ---------------------------------------------------------------- the chat

export class NodeChat {
  constructor(col, env) { this.col = col; this.env = env; this.sockets = new Map(); }

  async state() {
    const state = await this.col.read("chat", { messages: [], presence: {}, rooms: null });
    return state;
  }

  async save(state) { await this.col.write("chat", state); }

  // The web layer asks this class for room data over HTTP; sockets are a separate path.
  async fetch(request) {
    const path = typeof request === "string" ? request : routeName(request, "chat");
    const body = request && request.method === "POST" ? await request.json().catch(() => ({})) : {};
    const state = await this.state();
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    switch (path) {
      case "/presence": return json(this.presence(state, body.room || "lobby"));
      case "/history": return json(await this.history(body.room || "lobby", body));
      case "/rooms": return json(state.rooms || []);
      // A name the visitor chose: it replaces "Anonymous N" wherever they appear, and it is also
      // their proof of presence — a named visitor is someone who is here now.
      case "/name": {
        const state = await this.state();
        const id = String(body.id || "");
        const name = String(body.name || "").trim().slice(0, 32);
        if (!id || !name) return json({ error: "id and name are required" }, 400);
        const room = body.room || "lobby";
        state.presence[id] = { ...(state.presence[id] || {}), room, at: now(), anonymous: 0, display: name };
        await this.save(state);
        return json({ ok: true, name });
      }
      case "/post": {
        const saved = await this.post(body.room || "lobby", { author: body.author, display: body.display, body: body.text || body.body });
        if (!saved.error) this.broadcast(body.room || "lobby", { type: "message", message: saved });
        return json(saved, saved.error ? 400 : 200);
      }
      case "/vote": {
        const state2 = await this.state();
        const target = String(body.target || "");
        const value = Number(body.value) >= 0 ? 1 : -1;
        for (const m of state2.messages) if (m.id === target) m.votes = Number(m.votes || 0) + value;
        await this.save(state2);
        return json({ ok: true, target, value });
      }
      default: return json({ error: "unknown chat route", path }, 404);
    }
  }

  attach(ws, { room, user, display }) {
    const sid = newId("s");
    const meta = { room, user, display, sid };
    ws.meta = meta;
    const key = room;
    if (!this.sockets.has(key)) this.sockets.set(key, new Set());
    this.sockets.get(key).add(ws);
    this.touch(meta);
    this.send(ws, { type: "hello", room, sid });
    return meta;
  }

  async touch(meta) {
    const state = await this.state();
    const id = meta.user || `anon-${meta.sid}`;
    state.presence[id] = { room: meta.room, at: now(), anonymous: meta.user ? 0 : 1, display: meta.display || "" };
    await this.save(state);
  }

  send(ws, payload) {
    try { if (ws.readyState === 1) ws.send(JSON.stringify(payload)); } catch { /* closed */ }
  }

  broadcast(room, payload) {
    const set = this.sockets.get(room);
    if (!set) return;
    for (const ws of set) this.send(ws, payload);
  }

  presence(state, room) {
    const rings = [600, 3600, 21600, 86400];
    const buckets = rings.map(() => 0);
    const counts = { humans: 0, guests: 0, bots: 0, total: 0 };
    const online = [];
    const t = now();
    for (const [id, p] of Object.entries(state.presence)) {
      if (p.room !== room) continue;
      const age = (t - p.at) / 1000;
      if (age > rings[rings.length - 1]) continue;
      const idx = rings.findIndex((r) => age <= r);
      if (idx >= 0) buckets[idx] += 1;
      online.push({ user: p.anonymous ? null : id, name: p.display || (p.anonymous ? "Anonymous" : id),
                    anonymous: Boolean(p.anonymous), age: Math.round(age) });
    }
    // Three numbers, the same as the Worker's: people, guesses, bots. A named visitor is a person.
    for (const o of online) {
      counts.total += 1;
      if (/bot|spireason|laegna/i.test(o.name || "")) counts.bots += 1;
      else if (!o.anonymous || (o.name && !/^Anonymous/.test(o.name))) counts.humans += 1;
      else counts.guests += 1;
    }
    return { now: buckets[0], rings: rings.map((seconds, i) => ({ within: seconds, users: buckets[i] })),
             online, counts };
  }

  async history(room, { window = 3600, sort = "time", filter, hideFlags, limit = 100 } = {}) {
    const state = await this.state();
    const since = now() - window * 1000;
    let list = state.messages.filter((m) => m.room === room && m.created_at > since);
    // The same two filters as the Worker: everything, no doubt, no violations. The page always says
    // which; a caller that says nothing gets the quiet default — no doubt, no violations.
    if (hideFlags === false) filter = "none";
    if (filter == null) filter = "default";
    if (filter === "default") list = list.filter((m) => !(m.flags & (FLAGS.BORING | FLAGS.SUSPICIOUS | FLAGS.VIOLATION)));
    if (filter === "flags") list = list.filter((m) => !(m.flags & (FLAGS.BORING | FLAGS.SUSPICIOUS)));
    if (filter === "violation") list = list.filter((m) => !(m.flags & FLAGS.VIOLATION));
    if (sort === "significance") {
      const weight = (m) => Number(m.votes || 0) - ((Number(m.flags || 0) & (FLAGS.BORING | FLAGS.SUSPICIOUS)) ? 1 : 0);
      list.sort((a, b) => weight(b) - weight(a) || b.created_at - a.created_at);
    } else {
      list.sort((a, b) => a.created_at - b.created_at);
    }
    return list.slice(-limit);
  }

  async post(room, { author, display, body, flags = 0 }) {
    if (flags & FLAGS.VIOLATION) return { error: "blocked: violation (enforced)" };
    const state = await this.state();
    const text = String(body || "").slice(0, 4000);
    const at = now();
    const message = { id: newId("m"), room, author, display: display || "Anonymous",
                      body: text, text, at, created_at: at, flags: flags & 63, votes: 0 };
    if (!message.body.trim()) return { error: "empty message" };
    state.messages.push(message);
    state.messages = state.messages.slice(-5000);
    await this.save(state);
    return message;
  }
}

// ---------------------------------------------------------------- the gate

export class NodeGate {
  constructor(env) { this.env = env; }
  async fetch(request) {
    const path = typeof request === "string" ? request : routeName(request, "gate");
    const body = request && request.method === "POST" ? await request.json().catch(() => ({})) : {};
    if (path === "/check") {
      const text = String(body.text || "");
      const linky = (text.match(/https?:\/\//g) || []).length;
      const shouty = text.length > 12 && text === text.toUpperCase();
      const bit = linky >= 4 ? FLAGS.SUSPICIOUS : shouty ? FLAGS.BORING : 0;
      return new Response(JSON.stringify({ kind: bit ? "flag" : "ok", bit, blocked: false }), {
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
  }
}

// ---------------------------------------------------------------- static files and the web layer

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
  ".ico": "image/x-icon", ".webp": "image/webp",
};

async function serveStatic(pathname) {
  const aliases = { "/": "index.html", "/chat": "chat.html", "/embed": "embed.html", "/embed/": "embed.html",
    "/password": "password.html", "/password/": "password.html" };
  const rel = aliases[pathname] || pathname.replace(/^\//, "");
  const path = join(PUBLIC, rel);
  if (!path.startsWith(PUBLIC) || !existsSync(path)) return null;
  const ext = path.slice(path.lastIndexOf("."));
  const body = await readFile(path);
  return new Response(body, { headers: { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": "public, max-age=300" } });
}

// The app itself: static files, then the worker's routes. Node hosting and the serverless
// entry both call this, so there is one behaviour to reason about.
export async function createApp(runtimeEnv) {
  const { default: worker } = await import("./index.js");
  return {
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method === "GET" || request.method === "HEAD") {
        const stat = await serveStatic(url.pathname);
        if (stat) return stat;
      }
      return worker.fetch(request, runtimeEnv);
    },
  };
}

export async function startServer({ port = Number(process.env.PORT || 10000), env = process.env } = {}) {
  // `ws` is only needed to open a port, so a test or a script can use the classes without it.
  let WebSocketServer;
  try { ({ WebSocketServer } = await import("ws")); } catch { WebSocketServer = null; }
  const col = await openCollection(env);
  const registry = new NodeRegistry(col);
  const chat = new NodeChat(col, env);
  const gate = new NodeGate(env);
  // The local host is a stand-in for the deployment, and it says so: with no mail service and no
  // public address, it refuses to hand out links and refuses to mail, instead of pretending.
  const runtimeEnv = {
    ...env,
    LOCAL_HOST: "1",
    REGISTRY: { idFromName: () => "registry", get: () => registry },
    CHAT: { idFromName: (name) => name, get: () => chat },
    SPAM: { idFromName: () => "gate", get: () => gate },
  };
  const app = await createApp(runtimeEnv);

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const init = { method: req.method, headers: req.headers, url: req.url };
      if (chunks.length) init.body = Buffer.concat(chunks);
      const response = await app.fetch(new Request(url, init));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      const buffer = Buffer.from(await response.arrayBuffer());
      res.end(buffer);
    } catch (err) {
      console.error("[server]", err);
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(err && err.message || err) }));
    }
  });

  const wss = WebSocketServer ? new WebSocketServer({ noServer: true }) : null;
  if (!wss) console.log("[server] ws not installed: chat sockets are off, HTTP faces work");
  if (wss) server.on("upgrade", async (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname !== "/ws") { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const meta = chat.attach(ws, {
        room: url.searchParams.get("room") || "lobby",
        user: url.searchParams.get("user") || null,
        display: url.searchParams.get("display") || "Anonymous",
      });
      chat.history(meta.room, { window: 3600 }).then((messages) => chat.send(ws, { type: "history", messages }));
      chat.state().then((state) => chat.send(ws, { type: "presence", ...chat.presence(state, meta.room) }));
      ws.on("message", async (raw) => {
        let msg;
        try { msg = JSON.parse(String(raw)); } catch { return; }
        if (msg.type === "ping") { chat.send(ws, { type: "pong", at: now() }); return; }
        if (msg.type === "presence") {
          const state = await chat.state();
          chat.send(ws, { type: "presence", ...chat.presence(state, meta.room) });
          return;
        }
        if (msg.type === "history") {
          chat.send(ws, { type: "history", messages: await chat.history(meta.room, msg) });
          return;
        }
        if (msg.type === "say") {
          const verdict = await (await gate.fetch(new Request("https://gate/check", {
            method: "POST", body: JSON.stringify({ text: msg.body, author: meta.user }),
          }))).json();
          if (verdict.blocked) { chat.send(ws, { type: "error", error: "This message was flagged and not posted." }); return; }
          const saved = await chat.post(meta.room, { author: meta.user || `anon-${meta.sid}`,
                                                     display: meta.display, body: msg.body, flags: verdict.bit || 0 });
          if (saved.error) { chat.send(ws, { type: "error", error: saved.error }); return; }
          chat.broadcast(meta.room, { type: "message", message: saved });
          return;
        }
        if (msg.type === "vote") {
          const state = await chat.state();
          const m = state.messages.find((x) => x.id === msg.target);
          if (!m) return;
          m.votes = (m.votes || 0) + (Number(msg.value) || 0);
          await chat.save(state);
          chat.broadcast(meta.room, { type: "vote", target: m.id, votes: m.votes });
        }
      });
      ws.on("close", () => {
        const set = chat.sockets.get(meta.room);
        if (set) set.delete(ws);
      });
    });
  });

  await new Promise((resolve) => server.listen(port, "0.0.0.0", resolve));
  console.log(`[server] listening on http://0.0.0.0:${port}`);
  return { server, runtimeEnv, registry, chat, gate };
}

// Started directly (`node src/run.js`) rather than imported by a test.
const invoked = process.argv[1] ? process.argv[1].replace(/\\/g, "/") : "";
if (invoked && fileURLToPath(import.meta.url).replace(/\\/g, "/") === invoked) {
  startServer();
}
