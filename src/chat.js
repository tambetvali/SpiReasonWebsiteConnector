// ChatRoom: messages + presence + hibernating WebSockets.
// Writes are batched (one alarm flush or one write per four seconds) to stay inside the
// free tier's 100,000 SQLite row writes a day: at 100k messages a day that is one write
// per message per handler, not three.
// The DurableObject base class exists only on Cloudflare. Node hosting (src/run.js) provides
// its own classes, so this import must never be a hard requirement for the web layer.
const DurableObject = globalThis.DurableObject || class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } };
import { FLAGS } from "./bits.js";

const RINGS = [600, 3600, 21600, 86400];
const WRITE_EVERY = 4000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

export class ChatRoom extends (globalThis.__ChatRoomBase || DurableObject) {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, room TEXT, author TEXT, display TEXT, body TEXT,
      created_at INTEGER, flag INTEGER DEFAULT 0)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS presence (
      user_id TEXT, room TEXT, last_seen INTEGER, anonymous INTEGER DEFAULT 0,
      PRIMARY KEY (user_id, room))`);
    // Names are shown in the online list, so presence keeps the display name too.
    try { this.sql.exec("ALTER TABLE presence ADD COLUMN display TEXT"); } catch { /* already there */ }
    // Anonymous visitors get a number that stays with them: Anonymous 1, Anonymous 2, ...
    this.sql.exec(`CREATE TABLE IF NOT EXISTS anon_number (
      user_id TEXT PRIMARY KEY, num INTEGER UNIQUE, created_at INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS vote (
      target TEXT, voter TEXT, value INTEGER, voter_bits INTEGER DEFAULT 0, created_at INTEGER,
      PRIMARY KEY (target, voter))`);
    this.rings = (env.PRESENCE_RINGS || "").split(",").map(Number).filter(Boolean);
    if (!this.rings.length) this.rings = RINGS;
    this.pending = this.pending || new Map();
    this.queue = this.queue || [];
  }

  // Presence: at most one row write per user per WRITE_EVERY, the rest stay in memory.
  touch(userId, room, anonymous, display) {
    const now = Date.now();
    const key = `${userId}|${room}`;
    const name = display || this.nameOf(userId, room);
    this.pending.set(key, { userId, room, anonymous: anonymous ? 1 : 0, display: name, at: now });
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flushPresence();
      }, WRITE_EVERY);
    }
  }

  // The last name this visitor was shown by, or their number if they are anonymous.
  nameOf(userId, room) {
    if (!/^anon-/.test(userId)) {
      const row = this.sql.exec("SELECT display FROM presence WHERE user_id = ? ORDER BY last_seen DESC LIMIT 1", userId).toArray()[0];
      return (row && row.display) || userId;
    }
    const known = this.sql.exec("SELECT num FROM anon_number WHERE user_id = ?", userId).toArray()[0];
    if (known) return `Anonymous ${known.num}`;
    const last = this.sql.exec("SELECT MAX(num) AS n FROM anon_number").toArray()[0];
    const num = ((last && last.n) || 0) + 1;
    try { this.sql.exec("INSERT INTO anon_number (user_id, num, created_at) VALUES (?, ?, ?)", userId, num, Date.now()); }
    catch { return "Anonymous"; }
    return `Anonymous ${num}`;
  }

  async flushPresence() {
    if (!this.pending.size) return;
    const rows = [...this.pending.values()];
    this.pending.clear();
    for (const r of rows) {
      if (this.queue.length >= 200) {
        this.pending.set(`${r.userId}|${r.room}`, r);
        continue;
      }
      this.queue.push(r);
    }
    if (this.queue.length) {
      try {
        await this.ctx.storage.setAlarm(Date.now() + 1000);
      } catch {
        this.drain();
      }
    }
  }

  // One batched transaction: the alarm fires here, or a write path calls it directly.
  drain() {
    const rows = this.queue.splice(0, 200);
    if (!rows.length) return 0;
    this.ctx.storage.transactionSync(() => {
      for (const r of rows) {
        this.sql.exec(
          `INSERT INTO presence (user_id, room, last_seen, anonymous, display) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, room) DO UPDATE SET last_seen = excluded.last_seen, display = excluded.display`,
          r.userId, r.room, r.at, r.anonymous, r.display || null,
        );
      }
    });
    return rows.length;
  }

  async alarm() {
    this.flushPresence();
    this.drain();
    if (this.queue.length) this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  presence(room, viewer, blocked = []) {
    const now = Date.now();
    const rows = this.sql.exec("SELECT user_id, last_seen, anonymous FROM presence WHERE room = ?", room).toArray();
    const live = new Map(rows.map((r) => [r.user_id, r]));
    for (const r of this.pending.values()) {
      if (r.room === room) live.set(r.userId, { user_id: r.userId, last_seen: r.at, anonymous: r.anonymous });
    }
    const buckets = this.rings.map(() => 0);
    const online = [];
    for (const r of live.values()) {
      if (blocked.includes(r.user_id)) continue;
      const age = (now - r.last_seen) / 1000;
      if (age > this.rings[this.rings.length - 1]) continue;
      const idx = this.rings.findIndex((ring) => age <= ring);
      if (idx >= 0) buckets[idx] += 1;
      online.push({ user: r.anonymous ? null : r.user_id, name: r.display || this.nameOf(r.user_id, room), age: Math.round(age) });
    }
    return {
      now: buckets[0],
      rings: this.rings.map((seconds, i) => ({ within: seconds, users: buckets[i] })),
      online: online.sort((a, b) => a.age - b.age),
      anonymousCount: online.filter((o) => !o.user).length,
    };
  }

  post({ room, author, display, body, flags = 0 }) {
    const text = String(body || "").slice(0, 4000);
    if (!text.trim()) return { error: "empty message" };
    if (flags & FLAGS.VIOLATION) return { error: "blocked: violation (enforced)" };
    const id = crypto.randomUUID();
    this.sql.exec(
      "INSERT INTO messages (id, room, author, display, body, created_at, flag) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, room, author, display || "Anonymous", text, Date.now(), flags & 63,
    );
    return { id, room, author, display: display || "Anonymous", body: text, createdAt: Date.now(), flags: flags & 63 };
  }

  history(room, { window = 86400, sort = "time", hideFlags = true, limit = 100 } = {}) {
    const since = Date.now() - window * 1000;
    const rows = this.sql.exec(
      "SELECT * FROM messages WHERE room = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?",
      room, since, Math.min(limit * 4, 500),
    ).toArray();
    let list = rows.map((m) => ({ ...m, flags: m.flag || 0 }));
    if (hideFlags) list = list.filter((m) => !(m.flags & (FLAGS.BORING | FLAGS.SUSPICIOUS)) && !(m.flags & FLAGS.VIOLATION));
    if (sort === "interest" || sort === "trust" || sort === "verification") {
      const weight = (m) => {
        if (sort === "interest") return (m.flags & (FLAGS.BORING | FLAGS.SUSPICIOUS)) ? 0 : 1;
        const s = Number(m.votes || 0);
        if (sort === "trust") return s >= 4 ? 2 : s >= 1 ? 1 : 0;
        return s >= 2 ? 1 : 0;
      };
      list.sort((a, b) => weight(b) - weight(a) || b.created_at - a.created_at);
    }
    return list.slice(0, limit);
  }

  voteMessage(target, voter, value, voterBits) {
    this.sql.exec(
      `INSERT INTO vote (target, voter, value, voter_bits, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(target, voter) DO UPDATE SET value = excluded.value, voter_bits = excluded.voter_bits,
         created_at = excluded.created_at`,
      target, voter, Number(value) || 0, voterBits || 0, Date.now(),
    );
    return { ok: true, target, value: Number(value) || 0 };
  }

  messageVotes(id) {
    return this.sql.exec("SELECT voter, value FROM vote WHERE target = ?", id).toArray();
  }

  rooms() {
    return this.sql.exec(
      "SELECT room, COUNT(*) AS messages, MAX(created_at) AS last FROM messages GROUP BY room ORDER BY last DESC",
    ).toArray();
  }

  async broadcast(payload) {
    const text = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(text); } catch { /* closed socket */ }
    }
  }

  async webSocketMessage(ws, message) {
    let msg;
    try { msg = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message)); }
    catch { return; }
    const meta = ws.deserializeAttachment() || {};
    const room = meta.room || "lobby";
    const userId = meta.user || `anon-${meta.sid}`;
    this.touch(userId, room, !meta.user, meta.display);

    if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", at: Date.now() }));
      return;
    }
    if (msg.type === "presence") {
      ws.send(JSON.stringify({ type: "presence", ...this.presence(room, meta.user, meta.blocked || []) }));
      return;
    }
    if (msg.type === "history") {
      ws.send(JSON.stringify({ type: "history", messages: this.history(room, { window: msg.window, sort: msg.sort, hideFlags: msg.hideFlags !== false }) }));
      return;
    }
    if (msg.type === "say") {
      let flags = 0;
      let blocked = false;
      try {
        const res = await this.env.SPAM.get(this.env.SPAM.idFromName("gate")).fetch("https://gate/check", {
          method: "POST",
          body: JSON.stringify({ text: msg.body, author: meta.user || null }),
        });
        const verdict = await res.json();
        flags = verdict.bit || 0;
        blocked = Boolean(verdict.blocked);
      } catch { /* gate unavailable: the message still counts, unflagged */ }
      if (blocked) {
        ws.send(JSON.stringify({ type: "error", error: "This message was flagged as a violation and not posted." }));
        return;
      }
      this.drain(); // presence first, so the room stays consistent
      const saved = this.post({
        room, author: userId, display: meta.display || "Anonymous", body: msg.body, flags,
      });
      if (saved.error) { ws.send(JSON.stringify({ type: "error", error: saved.error })); return; }
      await this.broadcast({ type: "message", message: saved });
      return;
    }
    if (msg.type === "vote") {
      if (!meta.user) { ws.send(JSON.stringify({ type: "error", error: "Sign in to vote." })); return; }
      const result = this.voteMessage(msg.target, meta.user, msg.value, meta.bits || 0);
      await this.broadcast({ type: "vote", ...result });
    }
  }

  async webSocketClose(ws) {
    this.flushPresence();
    try { ws.close(); } catch { /* already closed */ }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      const room = url.searchParams.get("room") || "lobby";
      const user = url.searchParams.get("user") || null;
      const display = url.searchParams.get("display") || "Visitor";
      const sid = crypto.randomUUID();
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ room, user, display, sid, blocked: [] });
      this.touch(user || `anon-${sid}`, room, !user, display);
      server.send(JSON.stringify({ type: "hello", room, history: this.history(room, { window: 3600 }) }));
      return new Response(null, { status: 101, webSocket: client });
    }
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    switch (url.pathname) {
      case "/presence": {
        const blocked = body.viewer ? await this.bannedOf(body.viewer) : [];
        return json(this.presence(body.room || "lobby", body.viewer, blocked));
      }
      case "/history": return json(this.history(body.room || "lobby", body));
      case "/rooms": return json(this.rooms());
      case "/post": {
        this.drain();
        const saved = this.post({ room: body.room || "lobby", ...body });
        if (!saved.error) await this.broadcast({ type: "message", message: saved });
        return json(saved, saved.error ? 400 : 200);
      }
      case "/vote": {
        const saved = this.voteMessage(body.target, body.voter, body.value, body.voterBits);
        await this.broadcast({ type: "vote", ...saved });
        return json(saved);
      }
      case "/votes": return json(this.messageVotes(body.id));
      default: return json({ error: "unknown route" }, 404);
    }
  }

  async bannedOf(viewer) {
    try {
      const res = await this.env.REGISTRY.get(this.env.REGISTRY.idFromName("registry"))
        .fetch("https://registry/banned", { method: "POST", body: JSON.stringify({ id: viewer }) });
      const list = await res.json();
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }
}
