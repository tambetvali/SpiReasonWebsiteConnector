// ChatRoom: messages + presence + hibernating WebSockets.
// Writes are batched (one alarm flush or one write per four seconds) to stay inside the
// free tier's 100,000 SQLite row writes a day: at 100k messages a day that is one write
// per message per handler, not three.
// The DurableObject base class exists only on Cloudflare. Node hosting (src/run.js) provides
// its own classes, so this import must never be a hard requirement for the web layer.
const DurableObject = globalThis.DurableObject || class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } };
import { FLAGS } from "./bits.js";
import { canSee } from "./audience.js";
import { OFFICIAL, DEFAULT_ADS, roomTitle } from "./rooms.js";
import { AXES, roleWeight, views, rank, scoreOf, isInfo } from "./scores.js";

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
    // Who may see a message (JSON: private, to, avoid, owner), null for everybody. Enforced here, not in the page.
    try { this.sql.exec("ALTER TABLE messages ADD COLUMN audience TEXT"); } catch { /* there */ }
    // One picture per message, at most 256 KB, kept beside the words and served by the room.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS thumb (
      message_id TEXT PRIMARY KEY, mime TEXT, bytes BLOB, updated_at INTEGER)`);
    // Who was mentioned in a message: the notification is a row here, not a push to nobody.
    // Where each person last was: the browser's own copy can be cleared, this one cannot be lost.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS seen (
      user_id TEXT PRIMARY KEY, last_seen INTEGER, last_mine INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS mention (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, handle TEXT, message_id TEXT,
      room TEXT, author TEXT, display TEXT, body TEXT, created_at INTEGER, seen INTEGER DEFAULT 0)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS presence (
      user_id TEXT, room TEXT, last_seen INTEGER, anonymous INTEGER DEFAULT 0,
      PRIMARY KEY (user_id, room))`);
    // The bits of each visitor, beside the presence: the room can count by them without the registry.
    try { this.sql.exec("ALTER TABLE presence ADD COLUMN bits INTEGER DEFAULT 0"); } catch { /* there */ }
    try { this.sql.exec("ALTER TABLE presence ADD COLUMN chat_enabled INTEGER DEFAULT 1"); } catch { /* there */ }
    // Names are shown in the online list, so presence keeps the display name too.
    try { this.sql.exec("ALTER TABLE presence ADD COLUMN display TEXT"); } catch { /* already there */ }
    // A 32×32 picture at most, stored as bytes beside the name. A link would be a tracker.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS icon (user_id TEXT PRIMARY KEY, mime TEXT, bytes BLOB, updated_at INTEGER)`);
    // Anonymous visitors get a number that stays with them: Anonymous 1, Anonymous 2, ...
    this.sql.exec(`CREATE TABLE IF NOT EXISTS anon_number (
      user_id TEXT PRIMARY KEY, num INTEGER UNIQUE, created_at INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS vote (
      target TEXT, voter TEXT, value INTEGER, voter_bits INTEGER DEFAULT 0, created_at INTEGER,
      PRIMARY KEY (target, voter))`);
    // The six axes: one row per voter per axis per target (a message id, or "user:<id>").
    this.sql.exec(`CREATE TABLE IF NOT EXISTS axisvote (
      target TEXT, voter TEXT, axis TEXT, role TEXT, weight REAL, created_at INTEGER,
      PRIMARY KEY (target, voter, axis))`);
    // One pick of the day per reader: the one message they call interesting today. Picking another moves it.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daypick (voter TEXT, day TEXT, target TEXT, at INTEGER, PRIMARY KEY (voter, day))`);
    // Rooms: "lobby" always exists. "name" is an open room (anyone sets its topic); "handle/name" belongs to that user,
    // who alone (or a moderator) sets its topic and removes it.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS room (name TEXT PRIMARY KEY, owner_id TEXT, owner TEXT, topic TEXT, created_at INTEGER)`);
    try { this.sql.exec("ALTER TABLE room ADD COLUMN ads TEXT"); } catch { /* there */ }
    try { this.sql.exec("ALTER TABLE room ADD COLUMN created_by TEXT"); } catch { /* there */ }
    // Roles given by the owner or by power users; the owner and the e-mail list live in the environment.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS role (user_id TEXT PRIMARY KEY, role TEXT, by TEXT, at INTEGER)`);
    try { this.sql.exec("ALTER TABLE presence ADD COLUMN human INTEGER DEFAULT 0"); } catch { /* there */ }
    this.humans = this.humans || new Set();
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

  // Is this visitor a person? Evidence, not hope: a session (signed in), a name they chose, a small
  // picture they uploaded, and having actually written something. A visitor with none of that is a
  // guess — usually a tab left open — and is not shown by name.
  humanScore(userId, anonymous) {
    if (!anonymous && userId) return 1;                    // signed in: a person, as far as we can tell
    let score = 0;
    const named = this.sql.exec("SELECT display FROM presence WHERE user_id = ? AND display IS NOT NULL LIMIT 1", userId).toArray()[0];
    if (named && named.display && !/^Anonymous \d+$/.test(named.display)) score += 0.45;
    const pic = this.sql.exec("SELECT 1 FROM icon WHERE user_id = ? LIMIT 1", userId).toArray()[0];
    if (pic) score += 0.35;
    const said = this.sql.exec("SELECT 1 FROM messages WHERE author = ? LIMIT 1", userId).toArray()[0];
    if (said) score += 0.35;
    return Math.min(0.95, score);
  }

  profilesOf(room) {
    // Who is here, signed in, and allowed to speak: the room's own view of "people who can talk".
    const now = Date.now();
    const rows = this.sql.exec(
      "SELECT user_id, last_seen, anonymous, display, bits, chat_enabled FROM presence WHERE room = ?", room).toArray();
    const out = [];
    for (const r of rows) {
      if (r.anonymous) continue;
      if (now - Number(r.last_seen || 0) > this.rings[this.rings.length - 1] * 1000) continue;
      if (r.chat_enabled === 0) continue;
      out.push({ user: r.user_id, name: r.display || this.nameOf(r.user_id, room) || r.user_id,
        bits: Number(r.bits || 0) });
    }
    // Sorted by each axis, trust first: the order the page offers is the order the bits mean.
    const by = (bit) => [...out].sort((a, b) => ((b.bits & bit) ? 1 : 0) - ((a.bits & bit) ? 1 : 0));
    return {
      room, total: out.length,
      interest: by(1).filter((p) => p.bits & 1).length,
      trust: by(4).filter((p) => p.bits & 4).length,
      verification: by(2).filter((p) => p.bits & 2).length,
      people: out,
    };
  }

  presence(room, viewer, blocked = []) {
    const now = Date.now();
    const rows = this.sql.exec("SELECT user_id, last_seen, anonymous, human FROM presence WHERE room = ?", room).toArray();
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
      // An anonymous visitor is "maybe a robot" until the page has seen a person; then they count.
      const proven = this.humans.has(r.user_id) || Number(r.human || 0) === 1;
      const human = r.anonymous ? (proven ? 0.9 : Math.min(0.5, this.humanScore(r.user_id, true))) : 1;
      // A signed-in visitor is a person, full stop: `bot` is the only thing that can be said against
      // them, and only by their name.
      const isBot = !r.anonymous && /bot|spireason|laegna/i.test(String(r.display || r.user_id || ""));
      online.push({
        user: r.anonymous ? null : r.user_id,
        name: r.display || this.nameOf(r.user_id, room),
        age: Math.round(age),
        anonymous: Boolean(r.anonymous),
        human: Math.round(human * 100) / 100,
        bot: isBot ? 1 : 0,
      });
    }
    // Registered first, then the ones we are sure are people, then the guesses — newest doubt last.
    online.sort((a, b) =>
      (a.anonymous ? 1 : 0) - (b.anonymous ? 1 : 0) ||
      b.human - a.human ||
      a.age - b.age);
    // People, guesses and bots are three disjoint counts that add up to the room: nobody is counted
    // twice, and a signed-in visitor is never in "guesses".
    const bots = online.filter((o) => o.bot).length;
    const sure = online.filter((o) => !o.bot && !o.anonymous).length
      + online.filter((o) => !o.bot && o.anonymous && o.human >= 0.6).length;
    const guesses = online.length - sure - bots;
    return {
      now: buckets[0],
      rings: this.rings.map((seconds, i) => ({ within: seconds, users: buckets[i] })),
      online,
      // Three numbers, so a visitor can tell a busy room from a room full of idle tabs.
      // `guests` is the name the page reads; `guesses` is kept for anything that already asks for it.
      counts: { humans: sure, guests: guesses, guesses, bots, total: online.length },
      anonymousCount: online.filter((o) => o.anonymous).length,
    };
  }

  post({ room, author, display, body, flags = 0, image = null, handles = [], ambition = [], audience = null }) {
    if (!OFFICIAL[room] && !this.sql.exec("SELECT 1 FROM room WHERE name = ?", String(room)).toArray()[0]) return { error: "no such room" };
    const text = String(body || "").slice(0, 4000);
    // A picture on its own is a message too: a clip with no caption is still something said.
    if (!text.trim() && !image) return { error: "empty message" };
    if (flags & FLAGS.VIOLATION) return { error: "blocked: violation (enforced)" };
    const id = crypto.randomUUID();
    this.sql.exec(
      "INSERT INTO messages (id, room, author, display, body, created_at, flag, audience) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      id, room, author, display || "Anonymous", text, Date.now(), flags & 63, audience ? JSON.stringify(audience) : null,
    );
    const kept = image ? this.saveThumb(id, image) : false;
    // Ambition: the bits the author sets on their own words before they are posted.
    for (const axis of (Array.isArray(ambition) ? ambition : []).slice(0, 6)) {
      if (AXES.includes(axis) && author) this.setAxis(id, author, axis, true, "self", 0);
    }
    for (const handle of handles || []) this.notify(handle, { id, room, author, display, text });
    // `at` and `text` are the two names everything else reads; `body` and `createdAt` are kept for the
    // older callers, so one message has one shape wherever it is shown.
    return { id, room, author, display: display || "Anonymous", body: text, text, thumb: kept,
             at: Date.now(), createdAt: Date.now(), flags: flags & 63, audience };
  }

  setAxis(target, voter, axis, on, role, voterBits) {
    if (!AXES.includes(axis) || !target || !voter) return { error: "unknown axis" };
    if (on) {
      this.sql.exec(`INSERT INTO axisvote (target, voter, axis, role, weight, created_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(target, voter, axis) DO UPDATE SET role = excluded.role, weight = excluded.weight, created_at = excluded.created_at`,
        String(target), String(voter), axis, role, roleWeight(role, voterBits), Date.now());
    } else {
      this.sql.exec("DELETE FROM axisvote WHERE target = ? AND voter = ? AND axis = ?", String(target), String(voter), axis);
    }
    return { ok: true, target, axis, on: Boolean(on) };
  }

  votesByTarget() {
    const by = new Map();
    for (const r of this.sql.exec("SELECT target, voter, axis, role, weight FROM axisvote LIMIT 20000").toArray()) {
      if (!by.has(r.target)) by.set(r.target, []);
      by.get(r.target).push(r);
    }
    return by;
  }

  setPick(voter, target, on) {
    const day = new Date().toISOString().slice(0, 10);
    if (!voter || !target) return { error: "voter and target are required" };
    if (!on) { this.sql.exec("DELETE FROM daypick WHERE voter = ? AND day = ? AND target = ?", voter, day, target); return { ok: true, picked: false }; }
    const m = this.sql.exec("SELECT author FROM messages WHERE id = ?", target).toArray()[0];
    if (!m) return { error: "no such message" };
    if (m.author && m.author === voter) return { error: "A pick is for somebody else's message." };
    this.sql.exec(`INSERT INTO daypick (voter, day, target, at) VALUES (?, ?, ?, ?)
      ON CONFLICT(voter, day) DO UPDATE SET target = excluded.target, at = excluded.at`, voter, day, target, Date.now());
    return { ok: true, picked: true, day };
  }

  roleOf(id) {
    const row = this.sql.exec("SELECT role FROM role WHERE user_id = ?", String(id || "")).toArray()[0];
    return row ? row.role : null;
  }

  // The feed: ALL messages in the window twice over, once in calendar order and once in priority
  // order. Priority orders; it never filters. Only a removed (malicious) message leaves, and only
  // for those who may not see it: administrators and the owner still do, marked.
  feed(room, { window = 86400, viewer = null, viewerHandle = "", viewerRole = "visitor", limit = 200, noAds = false } = {}) {
    const now = Date.now();
    const rows = this.sql.exec(
      "SELECT * FROM messages WHERE room = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?",
      room, now - window * 1000, Math.min(limit, 300)).toArray().reverse();
    const votes = this.votesByTarget();
    const thumbs = new Set(this.sql.exec("SELECT message_id FROM thumb").toArray().map((r) => r.message_id));
    const mayWatch = viewerRole === "admin" || viewerRole === "owner";
    const mine = (list) => (list || []).filter((v) => viewer && v.voter === viewer).map((v) => v.axis);
    const authorViews = new Map();
    const authorOf = (id) => {
      if (!authorViews.has(id)) authorViews.set(id, views(votes.get(`user:${id}`), viewer));
      return authorViews.get(id);
    };
    const pickCount = new Map(this.sql.exec("SELECT target, COUNT(*) AS n FROM daypick GROUP BY target").toArray().map((r) => [r.target, Number(r.n)]));
    const today = new Date().toISOString().slice(0, 10);
    const myPick = viewer ? (this.sql.exec("SELECT target FROM daypick WHERE voter = ? AND day = ?", viewer, today).toArray()[0] || {}).target : null;
    let hidden = 0;
    const items = [];
    for (const m of rows) {
      if (!canSee(m, viewer, viewerHandle, m.audience)) continue;      // a whisper is not for this reader
      const v = views(votes.get(m.id), viewer);
      const a = m.author ? authorOf(m.author) : null;
      const removed = v.removed || Boolean(a && a.enforced.malicious && a.removed);
      if (removed && !mayWatch) { hidden += 1; continue; }
      const authorScore = a ? a.common.score : 0;
      items.push({
        id: m.id, room: m.room, author: m.author, display: m.display, text: m.body, body: m.body,
        audience: m.audience ? JSON.parse(m.audience) : null,
        at: m.created_at, flags: m.flag || 0, thumb: thumbs.has(m.id), removed,
        scores: { common: v.common, personal: v.personal, enforced: v.enforced },
        ambition: v.ambition, author_score: authorScore, info: isInfo(v),
        picks: pickCount.get(m.id) || 0, my_pick: myPick === m.id,
        mine: mine(votes.get(m.id)), author_mine: m.author ? mine(votes.get(`user:${m.author}`)) : [],
        rank: rank(v, authorScore, m.created_at, now, pickCount.get(m.id) || 0),
      });
    }
    let pool = [];
    if (!noAds) {
      // Advertised rooms: the messages somebody marked interesting, one per author, a few at a time, turning over
      // every three hours so that others get their turn. They never enter the CE column.
      const row = this.sql.exec("SELECT ads FROM room WHERE name = ?", room).toArray()[0];
      let ads = DEFAULT_ADS[room] || [];
      try { if (row && row.ads) ads = JSON.parse(row.ads); } catch { /* defaults */ }
      for (const ad of ads.filter((a) => a !== room).slice(0, 6)) {
        const sub = this.feed(ad, { window: 7 * 86400, viewer, viewerHandle, viewerRole, limit: 150, noAds: true });
        const seen = new Set();
        for (const it of sub.priority) {
          const liked = (it.picks || 0) > 0 || it.scores.common.score > 0 || it.ambition.interesting;
          if (!liked || it.info || it.removed || seen.has(it.author)) continue;
          seen.add(it.author);
          pool.push({ ...it, ad, adTitle: roomTitle(ad) });
        }
      }
      pool.sort((x, y) => y.rank - x.rank);
      if (pool.length > 4) {
        const slot = Math.floor(now / (3 * 3600 * 1000));
        const start = slot % pool.length;
        pool = Array.from({ length: 4 }, (_, i) => pool[(start + i) % pool.length]);
      }
    }
    const priority = [...items, ...pool].sort((x, y) => y.rank - x.rank || y.at - x.at);
    return { now, viewer, viewerRole, hidden, recent: items, priority };
  }

  saveThumb(messageId, image) {
    const bytes = image.bytes || "";
    const mime = String(image.mime || "image/png");
    // 256 KB as the person asked, counted before the base64 padding the transport adds.
    if (!messageId || !bytes || bytes.length > 256 * 1024 * 1.4) return false;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(mime)) return false;
    this.sql.exec(`INSERT INTO thumb (message_id, mime, bytes, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(message_id) DO UPDATE SET mime = excluded.mime, bytes = excluded.bytes`,
      messageId, mime, bytes, Date.now());
    return true;
  }

  // One mention, one row for the person mentioned. The page reads its own list; nothing is pushed
  // to a stranger, and the same message never notifies the same person twice.
  notify(handle, message) {
    const h = String(handle || "").toLowerCase();
    if (!h) return;
    const seen = this.sql.exec("SELECT id FROM mention WHERE handle = ? AND message_id = ?", h, message.id).toArray()[0];
    if (seen) return;
    this.sql.exec(`INSERT INTO mention (user_id, handle, message_id, room, author, display, body, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      message.author || null, h, message.id, message.room, message.author || null,
      message.display || "", String(message.text || "").slice(0, 200), Date.now());
  }

  // What is waiting for one handle: the newest first, and a count of what has not been read.
  notifications(handle) {
    const h = String(handle || "").toLowerCase();
    const rows = this.sql.exec(
      "SELECT * FROM mention WHERE handle = ? ORDER BY created_at DESC LIMIT 50", h).toArray();
    return { handle: h, unread: rows.filter((r) => !r.seen).length, items: rows };
  }

  seen(handle, upTo) {
    this.sql.exec("UPDATE mention SET seen = 1 WHERE handle = ? AND created_at <= ?",
      String(handle || "").toLowerCase(), upTo || Date.now());
    return { ok: true };
  }

  history(room, { window = 86400, sort = "time", filter = "none", hideFlags, limit = 100 } = {}) {
    const since = Date.now() - window * 1000;
    const rows = this.sql.exec(
      "SELECT * FROM messages WHERE room = ? AND created_at > ? ORDER BY created_at DESC LIMIT ?",
      room, since, Math.min(limit * 4, 500),
    ).toArray().filter((r) => !r.audience);
    let list = rows.map((m) => ({ ...m, text: m.body, at: m.created_at, flags: m.flag || 0,
      thumb: Boolean(this.sql.exec("SELECT 1 AS y FROM thumb WHERE message_id = ?", m.id).toArray()[0]) }));
    // Two filters and no more: leave everything in, drop the doubtful, or drop the violations.
    const keep = (m) => {
      const flags = Number(m.flags || 0);
      if (filter === "flags") return !(flags & (FLAGS.BORING | FLAGS.SUSPICIOUS));
      if (filter === "violation") return !(flags & FLAGS.VIOLATION);
      if (filter === "none") return true;
      // Nothing said: the quiet default. An older caller that passes hideFlags: false wants all.
      if (filter === "default" || (filter == null && hideFlags !== false)) {
        return !(flags & (FLAGS.BORING | FLAGS.SUSPICIOUS | FLAGS.VIOLATION));
      }
      return true;
    };
    list = list.filter(keep);
    // Significance is one number: the votes a message gathered, lifted by a message nobody flagged.
    if (sort === "significance") {
      const weight = (m) => Number(m.votes || 0) - ((Number(m.flags || 0) & (FLAGS.BORING | FLAGS.SUSPICIOUS)) ? 1 : 0);
      list.sort((a, b) => weight(b) - weight(a) || b.created_at - a.created_at);
    }
    return list.slice(0, limit);
  }

  roomOf(userId) {
    if (!userId) return null;
    const row = this.sql.exec("SELECT room FROM presence WHERE user_id = ?", userId).toArray()[0];
    return row ? row.room : null;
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
    if (msg.type === "human") {
      // The page saw a real person (a touch, a key, a pointer) and the hidden field stayed empty.
      if (!meta.user) {
        this.humans.add(userId);
        await this.flushPresence(); this.drain();
        this.sql.exec("UPDATE presence SET human = 1 WHERE user_id = ?", userId);
      }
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
        // The caller may say what it knows about a visitor's bits: the registry is not in this object.
        if (body.viewer && (body.bits != null || body.chatEnabled != null)) {
          this.sql.exec("UPDATE presence SET bits = COALESCE(?, bits), chat_enabled = COALESCE(?, chat_enabled) WHERE user_id = ?",
            body.bits == null ? null : Number(body.bits), body.chatEnabled == null ? null : (body.chatEnabled ? 1 : 0),
            String(body.viewer));
        }
        const p = this.presence(body.room || "lobby", body.viewer, blocked);
        // The three profile counts travel with the presence, so one request answers both questions.
        return json({ ...p, profiles: this.profilesOf(body.room || "lobby") });
      }
      case "/profiles": return json(this.profilesOf(body.room || "lobby"));
      // The picture for a visitor: bytes out, so the browser shows a data URL and no third party sees it.
      case "/icon": {
        const row = this.sql.exec("SELECT mime, bytes FROM icon WHERE user_id = ?", String(body.id || "")).toArray()[0];
        if (!row) return new Response("", { status: 404 });
        return new Response(row.bytes, { headers: { "content-type": row.mime || "image/png", "cache-control": "private, max-age=300" } });
      }
      case "/icon/save": {
        const id = String(body.id || "");
        const bytes = body.bytes || "";
        // 256 KB, the same as a picture on a message (base64 is about a third larger than the bytes).
        if (!id || bytes.length > 256 * 1024 * 1.4) return json({ error: "That picture is larger than 256 KB." }, 413);
        const mime = String(body.mime || "image/png");
        if (!/^image\/(png|jpeg|webp|gif)$/.test(mime)) return json({ error: "images only" }, 415);
        this.sql.exec(`INSERT INTO icon (user_id, mime, bytes, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET mime = excluded.mime, bytes = excluded.bytes, updated_at = excluded.updated_at`,
          id, mime, bytes, Date.now());
        return json({ ok: true });
      }
      // The picture of one message, and its small version: the page shows a thumbnail in the list and
      // the full picture when the message is opened, so a big clip is never loaded twice.
      case "/thumb": {
        const row = this.sql.exec("SELECT mime, bytes FROM thumb WHERE message_id = ?",
          String(body.id || "")).toArray()[0];
        if (!row) return new Response("", { status: 404 });
        const owner = this.sql.exec("SELECT author, room, audience FROM messages WHERE id = ?", String(body.id || "")).toArray()[0];
        if (owner && !canSee(owner, body.viewer, body.viewerHandle, owner.audience)) return new Response("", { status: 404 });
        return new Response(row.bytes, { headers: { "content-type": row.mime || "image/png",
          "cache-control": "private, max-age=86400" } });
      }
      case "/mentions": return json(this.notifications(body.handle));
      case "/feed": return json(this.feed(body.room || "lobby", body));
      case "/room/list": {
        const official = Object.entries(OFFICIAL).map(([name, o]) => ({ name, title: o.title, kind: o.kind, official: true, owner: null, topic: "" }));
        const rows = this.sql.exec("SELECT name, owner, topic, created_at FROM room ORDER BY created_at DESC LIMIT 200").toArray()
          .map((r) => ({ ...r, title: r.name, kind: r.owner ? "owned" : "free", official: false }));
        // How lively each room is: messages in the last day, to put the busier free rooms nearer the bottom.
        const since = Date.now() - 86400000;
        const busy = new Map(this.sql.exec("SELECT room, COUNT(*) AS n FROM messages WHERE created_at > ? AND audience IS NULL GROUP BY room", since).toArray().map((r) => [r.room, Number(r.n)]));
        return json([...official, ...rows].map((r) => ({ ...r, active: busy.get(r.name) || 0 })));
      }
      case "/room/create": {
        // The route has already decided who may open what; this stores it. A name that exists is simply joined.
        const name = String(body.name || "");
        if (OFFICIAL[name]) return json({ ok: true, name, existed: true });
        if (this.sql.exec("SELECT 1 FROM room WHERE name = ?", name).toArray()[0]) return json({ ok: true, name, existed: true });
        if (body.onlyOwner) return json({ error: "Only the owner of this name opens its rooms." }, 403);
        this.sql.exec("INSERT INTO room (name, owner_id, owner, topic, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)",
          name, body.ownerId || null, body.owner || null, String(body.topic || "").slice(0, 200), Date.now(), String(body.userId || ""));
        return json({ ok: true, name, existed: false });
      }
      case "/room/topic": {
        const name = String(body.name || "");
        const row = this.sql.exec("SELECT owner_id FROM room WHERE name = ?", name).toArray()[0];
        if (name === "lobby" || !row) return json({ error: "That room has no topic of its own." }, 404);
        if (row.owner_id && row.owner_id !== body.userId && !body.canModerate) return json({ error: "Only the owner sets the topic of this room." }, 403);
        this.sql.exec("UPDATE room SET topic = ? WHERE name = ?", String(body.topic || "").slice(0, 200), name);
        return json({ ok: true });
      }
      case "/room/delete": {
        const name = String(body.name || "");
        const row = this.sql.exec("SELECT owner_id FROM room WHERE name = ?", name).toArray()[0];
        if (!row) return json({ error: "No such room." }, 404);
        if (!(row.owner_id && row.owner_id === body.userId) && !body.canModerate) return json({ error: "Only the owner removes this room." }, 403);
        this.sql.exec("DELETE FROM thumb WHERE message_id IN (SELECT id FROM messages WHERE room = ?)", name);
        this.sql.exec("DELETE FROM messages WHERE room = ?", name);
        this.sql.exec("DELETE FROM room WHERE name = ?", name);
        await this.broadcast({ type: "poke" });
        return json({ ok: true });
      }
      case "/pick": return json(this.setPick(body.voter, body.target, body.on !== false));
      case "/axis": return json(this.setAxis(body.target, body.voter, body.axis, body.on !== false, body.role || "user", body.voterBits || 0));
      case "/role/of": {
        const out = {};
        for (const id of (Array.isArray(body.ids) ? body.ids : [body.id]).slice(0, 100)) out[id] = this.roleOf(id);
        return json(out);
      }
      case "/role/set": {
        // body: { target, role: "admin" | "power" | "none", callerRole, by }
        const target = String(body.target || "");
        const role = ["admin", "power", "none"].includes(body.role) ? body.role : null;
        if (!target || !role) return json({ error: "target and role are required" }, 400);
        if (body.callerRole === "owner") { /* the owner may set any */ }
        else if (["admin", "power"].includes(body.callerRole) && role === "power") {
          // A power user is made by verified and trusted weight, not by interest.
          const t = scoreOf(this.votesByTarget().get(`user:${target}`) || []);
          if (t.levels.verified < 1 || t.levels.trusted < 1) {
            return json({ error: "A power user needs both Verified and Trusted from others first." }, 403);
          }
        } else return json({ error: "You may not set that." }, 403);
        if (role === "none") this.sql.exec("DELETE FROM role WHERE user_id = ?", target);
        else this.sql.exec(`INSERT INTO role (user_id, role, by, at) VALUES (?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET role = excluded.role, by = excluded.by, at = excluded.at`,
          target, role, String(body.by || ""), Date.now());
        return json({ ok: true, target, role });
      }
      case "/since/mark": {
        // The button was clicked: from now on, "new" starts here.
        const who = String(body.viewer || "guest");
        this.sql.exec(`INSERT INTO seen (user_id, last_seen, last_mine) VALUES (?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET last_seen = excluded.last_seen`,
          who, Number(body.lastSeen || Date.now()), Number(body.lastMine || 0));
        return json({ ok: true });
      }
      case "/since": {
        // body: { viewer, lastSeen, lastMine }
        const room = body.room || "lobby";
        const since = Number(body.lastSeen || 0);
        const mine = Number(body.lastMine || 0);
        const one = (after) => Number((this.sql.exec(
          "SELECT COUNT(*) AS n FROM messages WHERE room = ? AND created_at > ? AND audience IS NULL", room, after).toArray()[0] || {}).n || 0);
        const lastMessage = Number((this.sql.exec(
          "SELECT MAX(created_at) AS t FROM messages WHERE room = ?", room).toArray()[0] || {}).t || 0);
        const lastMine = Number((this.sql.exec(
          "SELECT MAX(created_at) AS t FROM messages WHERE room = ? AND author = ?", room, String(body.viewer || "")).toArray()[0] || {}).t || 0);
        // The stored mark and the one the page sent: the later of the two is what "new" means.
        const row = this.sql.exec("SELECT last_seen, last_mine FROM seen WHERE user_id = ?",
          String(body.viewer || "")).toArray()[0] || {};
        const seenAt = Math.max(Number(row.last_seen || 0), since);
        const spokeAt = Math.max(Number(row.last_mine || 0), mine, lastMine);
        return json({ room, total: one(0), sinceLastSeen: one(seenAt), sinceLastMine: one(spokeAt),
          sinceTen: one(Date.now() - 600000), sinceFive: one(Date.now() - 300000),
          lastMessage, lastMine, at: Date.now() });
      }
      case "/mentions/seen": return json(this.seen(body.handle, body.upTo));
      // A name the visitor chose. It replaces "Anonymous N" everywhere they appear.
      case "/name": {
        const id = String(body.id || "");
        const name = String(body.name || "").trim().slice(0, 32);
        if (!id || !name) return json({ error: "id and name are required" }, 400);
        this.sql.exec(`UPDATE presence SET display = ? WHERE user_id = ?`, name, id);
        for (const [k, v] of this.pending) if (v.userId === id) v.display = name;
        return json({ ok: true, name });
      }
      case "/history": return json(this.history(body.room || "lobby", body));
      // An anonymous message: judged twice by the gate, then posted with no account behind it.
      case "/post/anonymous": {
        const room = body.room || "lobby";
        const text = String(body.text || "").slice(0, 4000);
        const name = String(body.name || "").trim().slice(0, 32) || "Anonymous";
        if (!text.trim()) return json({ error: "empty message" }, 400);
        let verdict = { blocked: false, bit: 0, engine: null };
        try {
          const res = await this.env.SPAM.get(this.env.SPAM.idFromName("gate"))
            .fetch("https://gate/anon", { method: "POST", body: JSON.stringify({ text }) });
          verdict = await res.json();
        } catch { /* no gate: local rules did not run, and the answer says so */ }
        if (verdict.blocked) {
          return json({ error: "That message was not published: it did not pass the check.", blocked: true,
            reasons: verdict.reasons || [], engine: verdict.engine || null }, 422);
        }
        this.drain();
        const saved = this.post({ room, author: null, display: name, body: text, flags: verdict.bit || 0 });
        if (!saved.error) await this.broadcast({ type: "message", message: saved });
        return json({ ...saved, anonymous: true, engine: verdict.engine || null,
          reasons: verdict.reasons || [] }, saved.error ? 400 : 200);
      }
      // A visitor asks for their own history to be destroyed: their messages, their presence, their
      // picture. A signed-in visitor is matched by their id; an anonymous one by the name they chose.
      case "/purge": {
        const who = String(body.who || "");
        const anonName = String(body.name || "");
        if (!who && !anonName) return json({ error: "who is required" }, 400);
        let removed = 0;
        if (who) {
          const rows = this.sql.exec("SELECT COUNT(*) AS n FROM messages WHERE author = ?", who).toArray()[0];
          removed += Number((rows && rows.n) || 0);
          this.sql.exec("DELETE FROM messages WHERE author = ?", who);
          this.sql.exec("DELETE FROM icon WHERE user_id = ?", who);
          this.sql.exec("DELETE FROM presence WHERE user_id = ?", who);
          this.sql.exec("DELETE FROM vote WHERE voter = ?", who);
        } else {
          const rows = this.sql.exec("SELECT COUNT(*) AS n FROM messages WHERE author IS NULL AND display = ?", anonName).toArray()[0];
          removed += Number((rows && rows.n) || 0);
          this.sql.exec("DELETE FROM messages WHERE author IS NULL AND display = ?", anonName);
        }
        await this.broadcast({ type: "history", messages: this.history(this.roomOf(who) || "lobby", { window: 86400 }) });
        return json({ ok: true, removed });
      }
      case "/rooms": return json(this.rooms());
      case "/post": {
        this.drain();
        // `body.text` is what the page sends; `body.body` is what the socket uses. One message.
        const saved = this.post({ room: body.room || "lobby", author: body.author, display: body.display,
          body: body.text || body.body, flags: body.flags || 0,
          image: body.image || null, handles: Array.isArray(body.handles) ? body.handles : [],
          ambition: Array.isArray(body.ambition) ? body.ambition : [], audience: body.audience || null });
        // A whisper never travels over the open socket: the others only learn that something changed.
        if (!saved.error) await this.broadcast(saved.audience ? { type: "poke" } : { type: "message", message: saved });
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
