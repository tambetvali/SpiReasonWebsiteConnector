// SpamGate: moderation for flags, with a budget.
//
// Two backends, same verdict shape:
//   Hugging Face Inference (free tier, token in HF_TOKEN) — the default, because it needs no paid plan;
//   OpenAI moderation (OPENAI_API_KEY) — still supported if a key is there.
// The local rules run first either way, so the free tier is not spent on obvious cases.
// Order of checks, cheapest and strictest first:
//   1. a fresh enforced violation  -> kicked out, no API call at all;
//   2. local rules (links, shouting, spam repeats) -> suspicious, no API call;
//   3. the per-day moderation budget -> OpenAI moderation, else a heuristic only.
// Violations the gate finds are written to the registry as enforced.
// On Cloudflare this is the platform base class; on Node (src/run.js) it is a plain stand-in.
const DurableObject = globalThis.DurableObject || class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } };
import { FLAGS } from "./bits.js";

const LINKY = /(https?:\/\/|www\.)|\b(bit\.ly|t\.me|wa\.me)\b/i;
const SHOUTY = /\b(free money|airdrop|crypto giveaway|casino|promo code|dm me|whatsapp \+?\d)/i;
const BORING = /^(\s*(ok+|okay|lol|nice|cool|thanks?|thx|hello|hi|hey|yes|no|k)\s*[.!]*\s*)$/i;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

export class SpamGate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, calls INTEGER DEFAULT 0)`);
  }

  registry() {
    return this.env.REGISTRY.get(this.env.REGISTRY.idFromName("registry"));
  }

  budgetLeft() {
    const day = new Date().toISOString().slice(0, 10);
    const limit = Number(this.env.MODERATION_DAILY_LIMIT || 400);
    const row = this.sql.exec("SELECT calls FROM spend WHERE day = ?", day).toArray()[0];
    return Math.max(0, limit - (row ? row.calls : 0));
  }

  spend() {
    const day = new Date().toISOString().slice(0, 10);
    this.sql.exec(
      `INSERT INTO spend (day, calls) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1`, day,
    );
  }

  local(text) {
    if (LINKY.test(text) || SHOUTY.test(text)) return { kind: "suspicious", reason: "links or promo pattern" };
    if (BORING.test(text)) return { kind: "boring", reason: "low-information message" };
    if (text.length > 40 && text.replace(/[^A-Z]/g, "").length > text.length * 0.6) {
      return { kind: "suspicious", reason: "shouting" };
    }
    return null;
  }

  // The paid check, made only after the kick-out and the local rules said nothing.
  // Hugging Face first: free, and a text-classification model says what it thinks per label.
  async moderateHf(text, token) {
    const model = this.env.HF_MODERATION_MODEL || "unitary/toxic-bert";
    this.spend();
    try {
      const res = await fetch(`https://api-inference.huggingface.co/models/${model}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ inputs: text, options: { wait_for_model: true } }),
      });
      if (!res.ok) return { kind: null, enforced: false, reasons: [`hf http ${res.status}`] };
      const data = await res.json();
      // Either [[{label,score}]] or [{label,score}].
      const rows = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : data;
      const scores = (Array.isArray(rows) ? rows : []).reduce((acc, r) => {
        if (r && r.label) acc[String(r.label).toLowerCase()] = Number(r.score || 0);
        return acc;
      }, {});
      const worst = Object.entries(scores).sort((a, b) => b[1] - a[1])[0] || ["", 0];
      const limit = Number(this.env.HF_MODERATION_THRESHOLD || 0.85);
      if (worst[1] >= limit) return { kind: "violation", enforced: true, reasons: [`hf: ${worst[0]} ${worst[1].toFixed(2)}`] };
      if (worst[1] >= limit * 0.75) return { kind: "suspicious", enforced: false, reasons: [`hf: ${worst[0]} ${worst[1].toFixed(2)}`] };
      return { kind: null, enforced: false, reasons: [] };
    } catch (err) {
      return { kind: null, enforced: false, reasons: [`hf offline: ${err && err.message}`] };
    }
  }

  // Which engine, decided in one place: MODERATION=auto|huggingface|openai|off, and only a key
  // makes an engine real. "auto" is Hugging Face when its token is there, else OpenAI.
  engine() {
    const asked = String(this.env.MODERATION || "auto").toLowerCase();
    const hf = Boolean(this.env.HF_TOKEN);
    const openai = Boolean(this.env.OPENAI_API_KEY);
    if (asked === "off" || asked === "none") return null;
    if (asked === "huggingface" || asked === "hf") return hf ? "huggingface" : null;
    if (asked === "openai") return openai ? "openai" : null;
    if (hf) return "huggingface";
    if (openai) return "openai";
    return null;
  }

  async moderate(text) {
    const hf = this.env.HF_TOKEN;
    const key = this.env.OPENAI_API_KEY;
    if (!this.engine()) return { kind: null, enforced: false, reasons: ["moderation is off (no HF_TOKEN or OPENAI_API_KEY)"] };
    if (this.budgetLeft() <= 0) return { kind: null, enforced: false, reasons: ["moderation budget spent for today"] };
    if (this.engine() === "huggingface") return this.moderateHf(text, hf);
    this.spend();
    try {
      const res = await fetch("https://api.openai.com/v1/moderations", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: "omni-moderation-latest", input: text }),
      });
      if (!res.ok) return { kind: null, enforced: false, reasons: [`moderation http ${res.status}`] };
      const data = await res.json();
      const r = data.results && data.results[0];
      if (r && r.flagged) {
        const reasons = Object.entries(r.categories || {}).filter(([, v]) => v).map(([k]) => k);
        return { kind: "violation", enforced: true, reasons };
      }
      return { kind: null, enforced: false, reasons: [] };
    } catch (err) {
      return { kind: null, enforced: false, reasons: [`moderation offline: ${err && err.message}`] };
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    const text = String(body.text || "");

    if (url.pathname === "/check") {
      // 1. Kick-out first, before anything costs a credit.
      if (body.author) {
        const res = await this.registry().fetch("https://registry/kick", { method: "POST", body: JSON.stringify({ id: body.author }) });
        const kick = await res.json();
        if (kick.kicked) {
          return json({ kind: "violation", enforced: true, blocked: true, bit: FLAGS.VIOLATION, reasons: ["kicked: fresh enforced violation"] });
        }
      }
      const local = this.local(text);
      if (local) {
        if (body.author) await this.apply(body.author, local, text);
        return json({ ...local, bit: FLAGS[local.kind.toUpperCase()] || 0, blocked: local.kind === "suspicious" });
      }
      const verdict = await this.moderate(text);
      if (verdict.kind && body.author) await this.apply(body.author, verdict, text);
      return json({ ...verdict, bit: verdict.kind ? FLAGS[verdict.kind.toUpperCase()] || 0 : 0 });
    }
    if (url.pathname === "/budget") {
      return json({ left: this.budgetLeft(), limit: Number(this.env.MODERATION_DAILY_LIMIT || 400) });
    }
    if (url.pathname === "/anon") {
      // An anonymous message, judged twice and never by the person's account (they have none):
      // the same text goes through the gate twice, and both answers must be clear of a violation.
      // Anything doubtful keeps the message off the page: an anonymous visitor cannot be banned, so
      // the only safe rule is to publish nothing that either check doubts.
      const first = this.local(text) || await this.moderate(text);
      if (first && first.kind) {
        return json({ kind: first.kind, bit: FLAGS[first.kind.toUpperCase()] || 0, blocked: true,
          reasons: [...(first.reasons || []), "first check"], engine: this.engine() });
      }
      const second = await this.moderate(text);
      if (second && second.kind) {
        return json({ kind: second.kind, bit: FLAGS[second.kind.toUpperCase()] || 0, blocked: true,
          reasons: [...(second.reasons || []), "second check"], engine: this.engine() });
      }
      // No engine: the message goes through on the local rules alone, and the page says the check was
      // only the local one. That is honest, and it is why the engine is worth switching on.
      return json({ kind: null, bit: 0, blocked: false, engine: this.engine(),
        reasons: this.engine() ? [] : ["local rules only: no moderation engine is configured"] });
    }
    if (url.pathname === "/message-verdict") {
      // Post-level verdict: what a single message carries, in flag bits.
      const local = this.local(text);
      if (local) return json({ kind: local.kind, bit: FLAGS[local.kind.toUpperCase()] || 0 });
      const verdict = await this.moderate(text);
      return json({ kind: verdict.kind, bit: verdict.kind ? FLAGS[verdict.kind.toUpperCase()] || 0 : 0 });
    }
    return json({ error: "unknown route" }, 404);
  }

  async apply(author, verdict, text) {
    const path = verdict.enforced ? "https://registry/gate" : "https://registry/report";
    // A local rule gives a kind without a list of reasons: the missing list made this throw, and the message went unjudged.
    const why = (Array.isArray(verdict.reasons) && verdict.reasons.length ? verdict.reasons : [verdict.rule || verdict.kind || "rule"]).join(",");
    const payload = verdict.enforced
      ? { target: author, kind: verdict.kind, reason: `${why} | ${String(text || "").slice(0, 120)}` }
      : { target: author, kind: verdict.kind, source: "gate", reason: why };
    await this.registry().fetch(path, { method: "POST", body: JSON.stringify(payload) });
  }
}
