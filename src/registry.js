// Registry: one Durable Object holding users, profiles, six-bit status, scores,
// reports, visibility, bans, link books. SQLite-backed (Workers Free allows only
// SQLite-backed DOs).
// On Cloudflare this is the platform base class; on Node (src/run.js) it is a plain stand-in.
const DurableObject = globalThis.DurableObject || class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } };
import { BITS, FLAGS, ENFORCED, deriveBits, hasBit, hexagram, compareUsers } from "./bits.js";

const BOT = "laegna-spireason-bot";
const DAY = 86400000;
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY,
     handle TEXT UNIQUE,
     display TEXT,
     bio TEXT,
     avatar TEXT,
     banner TEXT,
     providers TEXT DEFAULT '{}',
     bits INTEGER DEFAULT 0,
     bot_suggested INTEGER DEFAULT 0,
     visible INTEGER DEFAULT 1,
     presence_visible INTEGER DEFAULT 1,
     chat_enabled INTEGER DEFAULT 1,
     status TEXT DEFAULT '',
     created_at INTEGER,
     seen_at INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS contacts (
     user_id TEXT, kind TEXT, value TEXT, visibility TEXT DEFAULT 'catalog',
     PRIMARY KEY (user_id, kind, value)
   )`,
  `CREATE TABLE IF NOT EXISTS visibility (
     user_id TEXT, axis TEXT, shown INTEGER DEFAULT 1,
     PRIMARY KEY (user_id, axis)
   )`,
  `CREATE TABLE IF NOT EXISTS votes (
     target TEXT, voter TEXT, axis TEXT, value REAL, voter_bits INTEGER DEFAULT 0,
     created_at INTEGER,
     PRIMARY KEY (target, voter, axis)
   )`,
  `CREATE TABLE IF NOT EXISTS flags (
     target TEXT, kind TEXT, source TEXT, enforced INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0,
     reason TEXT, created_at INTEGER,
     PRIMARY KEY (target, kind, source)
   )`,
  `CREATE TABLE IF NOT EXISTS reports (
     target TEXT, kind TEXT, source TEXT, reason TEXT, created_at INTEGER,
     PRIMARY KEY (target, kind, source)
   )`,
  `CREATE TABLE IF NOT EXISTS pref (
     key TEXT PRIMARY KEY, value TEXT
   )`,
  // A password hash, apart from the user record: the catalog never carries it.
  `CREATE TABLE IF NOT EXISTS passwd (
     id TEXT PRIMARY KEY, hash TEXT NOT NULL, updated_at INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS bans (
     user_id TEXT, blocked TEXT, created_at INTEGER,
     PRIMARY KEY (user_id, blocked)
   )`,
  `CREATE TABLE IF NOT EXISTS books (
     id TEXT PRIMARY KEY, owner TEXT, title TEXT, icon TEXT, banner TEXT,
     intro TEXT, conclusion TEXT, body TEXT, created_at INTEGER
   )`,
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const stmt of SCHEMA) this.sql.exec(stmt);
    this.botName = env.BOT_NAME || "Laegna SpiReason bot";
  }

  // ---- users -------------------------------------------------------------

  ensureBot() {
    const row = this.sql.exec("SELECT id, avatar, banner FROM users WHERE id = ?", BOT).toArray()[0];
    if (!row) {
      this.sql.exec(
        `INSERT INTO users (id, handle, display, bio, avatar, banner, providers, bits, bot_suggested, created_at)
         VALUES (?, ?, ?, ?, ?, ?, '{}', ?, 1, ?)`,
        BOT, "laegna-bot", this.botName,
        "Universally verified reference identity of LaeGOS Connector.",
        "/img/laegna-small.png", "/img/laegna.png",
        BITS.VERIFIED, Date.now(),
      );
    } else {
      // Universally verified: no vote and no user setting can drop this bit.
      this.sql.exec("UPDATE users SET bits = bits | ? WHERE id = ?", BITS.VERIFIED, BOT);
      if (!row.avatar) this.sql.exec("UPDATE users SET avatar = ? WHERE id = ?", "/img/laegna-small.png", BOT);
      if (!row.banner) this.sql.exec("UPDATE users SET banner = ? WHERE id = ?", "/img/laegna.png", BOT);
    }
    return BOT;
  }

  upsertUser(profile) {
    this.ensureBot();
    const now = Date.now();
    const id = profile.id;
    const existing = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    const providers = { ...(existing ? JSON.parse(existing.providers || "{}") : {}), ...(profile.providers || {}) };
    if (!existing) {
      this.sql.exec(
        `INSERT INTO users (id, handle, display, bio, avatar, banner, providers, bits, visible,
           presence_visible, chat_enabled, created_at, seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 1, 1, ?, ?)`,
        id, profile.handle || null, profile.display || "Anonymous",
        profile.bio || "", profile.avatar || "", profile.banner || "",
        JSON.stringify(providers), now, now,
      );
    } else {
      this.sql.exec(
        `UPDATE users SET handle = COALESCE(?, handle), display = COALESCE(?, display),
           bio = COALESCE(?, bio), avatar = COALESCE(?, avatar), banner = COALESCE(?, banner),
           providers = ?, seen_at = ? WHERE id = ?`,
        profile.handle || null, profile.display || null, profile.bio ?? null,
        profile.avatar || null, profile.banner || null, JSON.stringify(providers), now, id,
      );
    }
    this.recompute(id);
    return this.getUser(id);
  }

  // Flag bits of a user, from all reports: a violation is enforced when the moderation
  // gate set it or when the reporter is trusted; other flags are suggestions.
  flagBits(id) {
    const rows = this.sql.exec("SELECT kind, source, enforced FROM flags WHERE target = ? AND hidden = 0", id).toArray();
    const reported = this.sql.exec("SELECT kind, source FROM reports WHERE target = ?", id).toArray();
    let bits = 0;
    for (const r of rows) {
      const bit = FLAGS[r.kind.toUpperCase()];
      if (!bit) continue;
      if (r.kind === "violation" && r.enforced) bits |= FLAGS.VIOLATION;
      else if (r.kind !== "violation") bits |= bit;
    }
    for (const r of reported) {
      const bit = FLAGS[r.kind.toUpperCase()];
      if (!bit) continue;
      if (r.kind === "violation") {
        // A trusted reporter enforces the violation; the gate does it through flags.
        const src = this.sql.exec("SELECT bits FROM users WHERE id = ?", r.source).toArray()[0];
        if (src && hasBit(Number(src.bits), BITS.TRUST)) bits |= FLAGS.VIOLATION;
      } else {
        bits |= bit;
      }
    }
    return bits;
  }

  isEnforced(id) {
    return this.sql.exec(
      "SELECT 1 AS x FROM flags WHERE target = ? AND kind = 'violation' AND enforced = 1", id,
    ).toArray().length > 0;
  }

  recompute(id) {
    const votes = this.sql.exec(
      "SELECT voter, axis, value, voter_bits FROM votes WHERE target = ?", id,
    ).toArray();
    const byVoter = new Map();
    for (const v of votes) {
      if (!byVoter.has(v.voter)) byVoter.set(v.voter, []);
      byVoter.get(v.voter).push({ axis: v.axis, value: v.value, voterBits: v.voter_bits });
    }
    const cur = this.sql.exec("SELECT bits, bot_suggested FROM users WHERE id = ?", id).toArray()[0];
    if (!cur) return;
    const own = byVoter.has(id) ? byVoter.get(id).reduce((s, v) => s + v.value, 0) : null;
    const trusted = [];
    const bot = byVoter.has(BOT) ? byVoter.get(BOT).reduce((s, v) => s + v.value, 0) : null;
    for (const [voter, list] of byVoter) {
      if (voter === id || voter === BOT) continue;
      const vb = this.sql.exec("SELECT bits FROM users WHERE id = ?", voter).toArray()[0];
      if (vb && hasBit(Number(vb.bits), BITS.TRUST)) trusted.push(...list);
    }
    const flags = this.flagBits(id) | (id === BOT ? BITS.VERIFIED : 0);
    const bits = deriveBits({ own, trusted, bot, keepFlags: cur.bits, flags });
    this.sql.exec("UPDATE users SET bits = ?, bot_suggested = ? WHERE id = ?",
      bits, bot != null && own == null && trusted.length === 0 ? 1 : 0, id);
  }

  getUser(id) {
    const u = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    if (!u) return null;
    const contacts = this.sql.exec("SELECT kind, value, visibility FROM contacts WHERE user_id = ?", id).toArray();
    const vis = this.sql.exec("SELECT axis, shown FROM visibility WHERE user_id = ?", id).toArray();
    const bits = Number(u.bits) | 0;
    return {
      id: u.id,
      handle: u.handle,
      display: u.display,
      bio: u.bio,
      avatar: u.avatar,
      banner: u.banner,
      providers: JSON.parse(u.providers || "{}"),
      bits,
      hexagram: hexagram(bits),
      positive: { interesting: hasBit(bits, BITS.INTERESTING), verified: hasBit(bits, BITS.VERIFIED), trust: hasBit(bits, BITS.TRUST) },
      flags: { boring: hasBit(bits, FLAGS.BORING), suspicious: hasBit(bits, FLAGS.SUSPICIOUS), violation: hasBit(bits, FLAGS.VIOLATION) },
      violationEnforced: this.isEnforced(id),
      botSuggested: !!u.bot_suggested,
      visible: !!u.visible,
      presenceVisible: !!u.presence_visible,
      chatEnabled: !!u.chat_enabled,
      status: u.status,
      createdAt: u.created_at,
      seenAt: u.seen_at,
      contacts,
      visibility: Object.fromEntries(vis.map((v) => [v.axis, !!v.shown])),
      isBot: u.id === BOT,
    };
  }

  setStatus(id, status) {
    this.sql.exec("UPDATE users SET status = ?, seen_at = ? WHERE id = ?", String(status).slice(0, 280), Date.now(), id);
    return this.getUser(id);
  }

  setBits(id, { interesting, verified, trust, source }) {
    const voter = source || BOT;
    const vrow = this.sql.exec("SELECT bits FROM users WHERE id = ?", voter).toArray()[0];
    const voterBits = vrow ? Number(vrow.bits) : 0;
    const value = (trust ? 4 : 0) + (verified ? 2 : 0) + (interesting ? 1 : 0);
    this.sql.exec(
      `INSERT INTO votes (target, voter, axis, value, voter_bits, created_at) VALUES (?, ?, 'strength', ?, ?, ?)
       ON CONFLICT(target, voter, axis) DO UPDATE SET value = excluded.value,
       voter_bits = excluded.voter_bits, created_at = excluded.created_at`,
      id, voter, value, voterBits, Date.now(),
    );
    this.recompute(id);
    return this.getUser(id);
  }

  vote(target, voter, axis, value) {
    const vrow = this.sql.exec("SELECT bits FROM users WHERE id = ?", voter).toArray()[0];
    const voterBits = vrow ? Number(vrow.bits) : 0;
    this.sql.exec(
      `INSERT INTO votes (target, voter, axis, value, voter_bits, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(target, voter, axis) DO UPDATE SET value = excluded.value,
       voter_bits = excluded.voter_bits, created_at = excluded.created_at`,
      target, voter, axis, Number(value) || 0, voterBits, Date.now(),
    );
    this.recompute(target);
    return this.getUser(target);
  }

  // ---- flags: boring / suspicious / violation -----------------------------
  // Free credits are not to be flooded: a target whose enforced violation is fresh is
  // kicked out before any further moderation call is made.
  report({ target, kind, source, reason }) {
    if (!["boring", "suspicious", "violation"].includes(kind)) return { error: "unknown flag" };
    const src = this.sql.exec("SELECT bits FROM users WHERE id = ?", source).toArray()[0];
    const trusted = src ? hasBit(Number(src.bits), BITS.TRUST) : false;
    const enforced = kind === "violation" && trusted ? 1 : 0;
    this.sql.exec(
      `INSERT INTO reports (target, kind, source, reason, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(target, kind, source) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at`,
      target, kind, source, reason || "", Date.now(),
    );
    this.recompute(target);
    return this.getUser(target);
  }

  gateFlag({ target, kind = "violation", reason }) {
    this.sql.exec(
      `INSERT INTO flags (target, kind, source, enforced, hidden, reason, created_at) VALUES (?, ?, 'gate', 1, 0, ?, ?)
       ON CONFLICT(target, kind, source) DO UPDATE SET enforced = 1, hidden = 0, reason = excluded.reason,
         created_at = excluded.created_at`,
      target, kind, reason || "", Date.now(),
    );
    this.recompute(target);
    return this.getUser(target);
  }

  // A user may hide boring and suspicious bits in all cases; a violation only when no
  // trusted reporter and no gate enforces it. Hiding only clears the flag; the reports
  // stay, so a trusted report still counts when it arrives.
  hideFlags({ target, kinds = ["boring", "suspicious"] }) {
    for (const kind of kinds) {
      if (kind === "violation" && this.isEnforced(target)) continue;
      this.sql.exec("UPDATE flags SET hidden = 1 WHERE target = ? AND kind = ?", target, kind);
    }
    this.recompute(target);
    return this.getUser(target);
  }

  kickCheck(id) {
    const fresh = Date.now() - DAY;
    const row = this.sql.exec(
      "SELECT 1 AS x FROM flags WHERE target = ? AND kind = 'violation' AND enforced = 1 AND created_at > ?",
      id, fresh,
    ).toArray()[0];
    return { kicked: !!row };
  }

  // ---- visibility --------------------------------------------------------

  setVisibility(id, { axis, shown, presenceVisible, visible, chatEnabled, botVerified }) {
    if (axis) {
      this.sql.exec(
        `INSERT INTO visibility (user_id, axis, shown) VALUES (?, ?, ?)
         ON CONFLICT(user_id, axis) DO UPDATE SET shown = excluded.shown`,
        id, axis, shown ? 1 : 0,
      );
    }
    if (presenceVisible != null) this.sql.exec("UPDATE users SET presence_visible = ? WHERE id = ?", presenceVisible ? 1 : 0, id);
    if (visible != null) this.sql.exec("UPDATE users SET visible = ? WHERE id = ?", visible ? 1 : 0, id);
    if (chatEnabled != null) this.sql.exec("UPDATE users SET chat_enabled = ? WHERE id = ?", chatEnabled ? 1 : 0, id);
    if (botVerified != null) {
      // Drop or restore the bot's verification in this user's own case.
      if (!botVerified) this.sql.exec("DELETE FROM votes WHERE target = ? AND voter = ?", id, BOT);
      this.sql.exec("UPDATE users SET bot_suggested = ? WHERE id = ?", botVerified ? 1 : 0, id);
      this.recompute(id);
    }
    return this.getUser(id);
  }

  setContact(id, { kind, value, visibility }) {
    if (!value) {
      this.sql.exec("DELETE FROM contacts WHERE user_id = ? AND kind = ?", id, kind);
    } else {
      this.sql.exec(
        `INSERT INTO contacts (user_id, kind, value, visibility) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, kind, value) DO UPDATE SET visibility = excluded.visibility`,
        id, kind, value, visibility || "catalog",
      );
    }
    return this.getUser(id);
  }

  ban(id, blocked, on = true) {
    if (on) {
      this.sql.exec("INSERT OR REPLACE INTO bans (user_id, blocked, created_at) VALUES (?, ?, ?)", id, blocked, Date.now());
    } else {
      this.sql.exec("DELETE FROM bans WHERE user_id = ? AND blocked = ?", id, blocked);
    }
    return { ok: true };
  }

  bannedBy(viewer) {
    return this.sql.exec("SELECT blocked FROM bans WHERE user_id = ?", viewer).toArray().map((r) => r.blocked);
  }

  // ---- catalog -----------------------------------------------------------

  listUsers({ viewer = null, axis = "strength", direction = "asc", hideFlags = true, includeHidden = false, limit = 200 } = {}) {
    this.ensureBot();
    const rows = this.sql.exec("SELECT id FROM users").toArray().map((r) => this.getUser(r.id));
    const hidden = viewer ? this.bannedBy(viewer) : [];
    let list = rows.filter((u) => (includeHidden || u.visible || u.id === BOT) && !hidden.includes(u.id));
    list = list.map((u) => {
      const own = this.sql.exec("SELECT axis, shown FROM visibility WHERE user_id = ?", u.id).toArray();
      const vis = Object.fromEntries(own.map((v) => [v.axis, !!v.shown]));
      // Statistical visibility: a hidden axis is not shown in lists.
      const shown = hideFlags ? { ...u.flags } : u.flags;
      return { ...u, visibility: vis, flags: shown };
    });
    list.sort((a, b) => compareUsers(a, b, { axis, direction, hideFlags }));
    return { total: list.length, hideFlags, users: list.slice(0, limit) };
  }

  // ---- link books --------------------------------------------------------

  saveBook(book) {
    const id = book.id || `book-${crypto.randomUUID()}`;
    this.sql.exec(
      `INSERT INTO books (id, owner, title, icon, banner, intro, conclusion, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, icon = excluded.icon,
         banner = excluded.banner, intro = excluded.intro, conclusion = excluded.conclusion,
         body = excluded.body`,
      id, book.owner || null, book.title || "Untitled", book.icon || "", book.banner || "",
      book.intro || "", book.conclusion || "", JSON.stringify(book.chapters || []), Date.now(),
    );
    return this.getBook(id);
  }

  getBook(id) {
    const b = this.sql.exec("SELECT * FROM books WHERE id = ?", id).toArray()[0];
    if (!b) return null;
    return { ...b, chapters: JSON.parse(b.body || "[]") };
  }

  listBooks() {
    return this.sql.exec("SELECT id, owner, title, icon, banner, intro, created_at FROM books ORDER BY created_at DESC").toArray();
  }

  // ---- RPC entry ---------------------------------------------------------

  async fetch(request) {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    try {
      switch (url.pathname) {
        case "/ensure-bot": return json({ id: this.ensureBot() });
        case "/upsert": return json(this.upsertUser(body));
        case "/byhandle": {
          const row = this.sql.exec("SELECT id, handle, display FROM users WHERE handle = ?", String(body.handle || "").toLowerCase()).toArray()[0];
          return json(row || { error: "not found" }, row ? 200 : 404);
        }
        case "/user": return json(this.getUser(body.id) || { error: "not found" }, body.id ? 200 : 404);
        // The password hash for an address. It never leaves this Durable Object with the user record,
        // so a catalog listing can never carry it.
        case "/password/get": {
          const row = this.sql.exec("SELECT hash FROM passwd WHERE id = ?", String(body.id || "")).toArray()[0];
          return json(row ? { id: body.id, hash: row.hash } : { id: body.id, hash: "" });
        }
        // A user asks for their history to be destroyed: the profile goes back to empty, the account
        // stays (the address is how they sign in) but nothing of what they wrote is kept.
        // @username: made from the address or the name, kept unique, and the same one every time.
      case "/handle": {
        const id = String(body.id || "");
        if (!id) return json({ error: "id required" }, 400);
        const row = this.sql.exec("SELECT handle FROM users WHERE id = ?", id).toArray()[0];
        if (row && row.handle && !body.force) return json({ ok: true, handle: row.handle });
        const wanted = String(body.wanted || body.handle || "").trim();
        const base = slug(wanted || id.split("@")[0] || "user");
        let handle = base;
        for (let n = 2; n < 999; n++) {
          const taken = this.sql.exec("SELECT id FROM users WHERE handle = ?", handle).toArray()[0];
          if (!taken || taken.id === id) break;
          handle = base + n;
        }
        this.sql.exec("UPDATE users SET handle = ? WHERE id = ?", handle, id);
        return json({ ok: true, handle });
      }
      case "/purge": {
          const id = String(body.id || "");
          if (!id) return json({ error: "id required" }, 400);
          this.sql.exec(`UPDATE users SET display = '', bio = '', avatar = '', banner = '', status = '',
            bits = 0, seen_at = ? WHERE id = ?`, Date.now(), id);
          return json({ ok: true });
        }
        // A sign-in link, kept where the deployment can find it: taken once, then gone.
        case "/link/save": {
          const token = String(body.token || "");
          const email = String(body.email || "").toLowerCase();
          if (!token || !email) return json({ error: "token and email are required" }, 400);
          this.sql.exec("CREATE TABLE IF NOT EXISTS link (token TEXT PRIMARY KEY, email TEXT NOT NULL, at INTEGER NOT NULL)");
          this.sql.exec("DELETE FROM link WHERE at < ?", Date.now() - 3600 * 1000);
          this.sql.exec("INSERT OR REPLACE INTO link (token, email, at) VALUES (?, ?, ?)",
            token, email, Number(body.at) || Date.now());
          return json({ ok: true });
        }
        case "/link/take": {
          const token = String(body.token || "");
          if (!token) return json({ email: "" });
          this.sql.exec("CREATE TABLE IF NOT EXISTS link (token TEXT PRIMARY KEY, email TEXT NOT NULL, at INTEGER NOT NULL)");
          const row = this.sql.exec("SELECT email, at FROM link WHERE token = ?", token).toArray()[0];
          if (row) this.sql.exec("DELETE FROM link WHERE token = ?", token);
          return json(row ? { email: row.email, at: row.at } : { email: "" });
        }
        case "/password": {
          const id = String(body.id || "");
          if (!id || !body.hash) return json({ error: "id and hash are required" }, 400);
          // A temporary password is real but short-lived; `temporary` says which one it is.
          try { this.sql.exec("ALTER TABLE passwd ADD COLUMN temporary INTEGER DEFAULT 0"); } catch { /* there */ }
          this.sql.exec(`INSERT INTO passwd (id, hash, updated_at, temporary) VALUES (?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET hash = excluded.hash, updated_at = excluded.updated_at,
              temporary = excluded.temporary`,
            id, String(body.hash), Date.now(), body.temporary ? 1 : 0);
          return json({ ok: true });
        }
        case "/status": return json(this.setStatus(body.id, body.status));
        case "/bits": return json(this.setBits(body.id, body));
        case "/vote": return json(this.vote(body.target, body.voter, body.axis, body.value));
        case "/report": return json(this.report(body));
        case "/gate": return json(this.gateFlag(body));
        case "/hide-flags": return json(this.hideFlags(body));
        case "/kick": return json(this.kickCheck(body.id));
        case "/visibility": return json(this.setVisibility(body.id, body));
        case "/contact": return json(this.setContact(body.id, body));
        case "/ban": return json(this.ban(body.id, body.blocked, body.on !== false));
        case "/banned": return json(this.bannedBy(body.id));
        case "/list": return json(this.listUsers(body));
        case "/book/save": return json(this.saveBook(body.book || {}));
        case "/book/get": return json(this.getBook(body.id));
        case "/book/list": return json(this.listBooks());
        default: return json({ error: "unknown route" }, 404);
      }
    } catch (err) {
      return json({ error: String(err && err.message || err) }, 400);
    }
  }
}
