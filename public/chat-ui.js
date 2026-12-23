// The interface layer of the chat page. chat.html calls repaintLog() and reads showAll but never
// defined them, so no message was ever drawn; this file defines them, and lays out messages, pictures,
// names and the frame cookie. Loaded by the /chat route after chat.html. Folding it into chat.html is
// planned (docs/CLAUDE-REPORT.md).
(function () {
  "use strict";
  window.showAll = true;               // no "a few from each": the Selection tab does the choosing

  const style = document.createElement("style");
  style.textContent = `
  .msg .main { flex: 1 1 auto; min-width: 0; }
  .msg.is-short .said .body { font-size: 1.12em; }
  .msg.is-long .said .body { font-size: 12px; line-height: 1.45; color: var(--ink); }
  .msg.is-long .who { font-size: 12px; }
  .msg .said .body { min-width: 0; overflow-wrap: anywhere; }
  .msg .said .body.folded:not(.open) { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .msg button.more { font-size: 11px; padding: 0 8px; margin-top: 2px; border-radius: 999px; background: transparent; color: var(--accent); border-color: var(--line); }
  .msg .said.long .thumb { max-height: 56px; max-width: 72px; }
  .msg .said.short .thumb { max-height: 168px; max-width: 240px; }
  .msg .body a { color: var(--accent); }

  .tabs { display: flex; gap: 6px; align-items: center; padding: 4px 6px; position: sticky; top: 0; background: var(--bg, #fff); z-index: 2; }
  .tabs button { border-radius: 999px; padding: 3px 12px; }
  .tabs button.on { background: var(--accent); color: #fff; }
  .roleNote { margin-left: auto; font-size: 11px; opacity: .7; }
  .msg.hot { background: rgba(37, 99, 235, .09); border-left: 3px solid #2563eb; padding-left: 4px; }
  button.readx { font-size: 11px; padding: 0 6px; border-radius: 999px; }
  .handle { font-size: 11px; opacity: .6; margin-left: 4px; }
  #window, #sort, #filter, #moreBtn { display: none !important; }
  #viewAll .col { max-height: 72vh; overflow-y: auto; }
  #statusSel, #signOutBtn { font-size: 12px; }
  #consent { display: none !important; }
  button.pickb { font-size: 11px; padding: 0 6px; border-radius: 999px; } button.pickb.on { background: #d97706; color: #fff; }
  .msg.info { opacity: .78; } .msg.info .said .body { font-size: 11px; max-height: 3.2em; overflow: hidden; }
  .msg.info .said .body.open { max-height: none; }
  .msg .row { display: flex; gap: 10px; align-items: flex-start; }
  .msg.is-poster .row { align-items: center; gap: 14px; }
  .avwrap { position: relative; display: block; flex: 0 0 auto; border-radius: 50%; overflow: hidden; }
  .avwrap.big { width: 64px; height: 64px; } .avwrap.mid { width: 36px; height: 36px; } .avwrap.small { width: 22px; height: 22px; margin-top: 2px; }
  .avwrap .letter { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700;
    background: hsl(var(--h, 210) 55% 45%); }
  .avwrap.big .letter { font-size: 28px; } .avwrap.mid .letter { font-size: 16px; } .avwrap.small .letter { font-size: 11px; }
  .avwrap img.av { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border: 0; border-radius: 0; background: transparent; }
  .msg.is-short .said .body { font-size: 15px; line-height: 1.35; }
  .msg.is-poster .said .body { font-size: clamp(26px, 4.6vw, 50px); line-height: 1.08; font-weight: 700; letter-spacing: -.01em; overflow-wrap: anywhere; }
  .msg.is-poster .said .thumb { max-height: 168px; max-width: 240px; }
  .msg { contain: layout style; }
  .sizes { display: inline-flex; gap: 2px; margin-left: 8px; } .sizes button { padding: 1px 8px; font-size: 12px; border-radius: 6px; }
  .sizes button.on { background: var(--accent); color: #fff; }
  html.sz-low .pane.two { grid-template-columns: 1fr; } html.sz-low .pane.two section:nth-child(2), html.sz-low .pane h4 { display: none; }
  html.sz-low #meRow, html.sz-low details.ambition, html.sz-low #say .tools { display: none !important; }
  html.sz-low .pane .col { max-height: none; }
  html.sz-long:not(.framed), html.sz-long:not(.framed) body { height: 300vh; overflow: visible; }
  html.sz-low:not(.framed), html.sz-low:not(.framed) body { height: 240px; }
  html.sz-long .pane .col { max-height: none; }
  :root { --ochre: #8F6700; }
  #scroller { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: row; align-items: stretch; overflow-anchor: auto; background: var(--paper); }
  #mainCol { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
  #here { display: none !important; }
  #side { flex: 0 0 196px; align-self: flex-end; display: flex; flex-direction: column; gap: 2px; padding: 4px 6px; border-right: 1px solid var(--line); font-size: 12px; background: var(--paper); }
  #side.closed { flex-basis: 30px; padding: 4px 2px; } #side.closed > *:not(#sideToggle) { display: none !important; }
  #side h5 { margin: 6px 0 2px; font-size: 11px; opacity: .6; text-transform: uppercase; letter-spacing: .04em; }
  #side button.room { text-align: left; border-radius: 6px; padding: 2px 6px; display: flex; justify-content: space-between; gap: 4px; }
  #side button.room.on { background: var(--accent); color: #fff; } #side button.room .n { opacity: .7; font-size: 11px; }
  #side button.room.official { font-weight: 600; } #side button.room.meta { border: 1px solid var(--accent); }
  #side .custom { border-style: dashed; } #side input { width: 100%; font-size: 12px; }
  #sideUsers { display: flex; flex-direction: column; gap: 2px; } #sideUsers .one { border: 0; padding: 0 4px; } #sideUsers .one.me { font-weight: 700; }
  #sideToggle { margin-top: 6px; font-size: 11px; border-radius: 999px; }
  #log { overflow: visible !important; flex: 0 0 auto !important; margin-top: auto; }
  .pane.two { align-items: end; }
  .pane .col { max-height: none !important; overflow: visible !important; }
  .pane section h4 { position: sticky; top: 30px; z-index: 1; background: var(--paper); margin: 0; padding: 4px 0; }
  button.showmore { font-size: 11px; padding: 0 10px; border-radius: 999px; margin: 2px 0; }
  #mainCol > #say, #mainCol > #signin { display: contents; }
  #mainCol > #say[hidden], #mainCol > #signin[hidden] { display: none !important; }
  .inputrow { position: sticky; bottom: 0; z-index: 3; display: flex; align-items: center; gap: 6px; padding: 6px 10px;
    background: var(--paper); border-top: 1px solid var(--line); }
  .inputrow textarea, .inputrow #signinForm { flex: 1 1 auto; min-width: 0; } .inputrow #signinForm { display: flex; gap: 6px; }
  #scroller .tools, #scroller details.ambition, #scroller .signin .hint, #frameNote { padding: 2px 10px; }
  #meRow { display: none !important; } #meRow.open { display: flex !important; padding: 4px 10px; gap: 6px; flex-wrap: wrap; }
  #myAvatar, #myNameText { cursor: pointer; }
  #frameNote .btn { display: inline-block; border: 1px solid var(--line); border-radius: 999px; padding: 1px 10px; margin: 2px 4px 2px 0; text-decoration: none; color: var(--accent); }
  .here .others { font-size: 11px; border-radius: 999px; padding: 0 8px; } .here .one.anon { opacity: .7; border-style: dashed; }
  .sc.y, .count-yellow { color: var(--ochre); }
  @media (max-width: 700px) {
    html:not(.sz-low) .pane.two { grid-template-columns: 1fr; } .pane.two section:first-child { display: none; }
    .tools .hint { display: none; }
  }
  @media (max-width: 560px) { #rings, #counts, #bits3, .here, .tools .hint { display: none !important; } }
  .flag.aud { color: var(--ochre); border: 1px solid var(--ochre); border-radius: 999px; padding: 0 6px; font-size: 11px; }
  #audPreview { padding: 2px 10px; font-size: 12px; color: var(--ochre); } #audPreview:empty { display: none; }
  #toLatest { position: fixed; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 5; border-radius: 999px; padding: 4px 14px;
    box-shadow: 0 2px 8px rgba(0,0,0,.25); }
  #roomSel { font-size: 12px; max-width: 150px; margin-left: 6px; }
  #roomBar { padding: 2px 10px; font-size: 12px; min-height: 0; } #roomBar:empty { display: none; } #roomBar .topic { color: var(--muted); margin-right: 6px; }
  #roomBar button { font-size: 11px; padding: 0 8px; border-radius: 999px; } #roomBar input { font-size: 12px; min-width: 200px; }
  .pane[hidden] { display: none !important; }
  .pane.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 0 6px; }
  .pane section h4 { margin: 4px 0; font-size: 12px; opacity: .7; font-weight: 600; }
  .pane .col { min-width: 0; }
  @media (min-width: 700px) { .pane .col { max-height: 62vh; overflow-y: auto; } }
  @media (max-width: 699px) { .pane.two { grid-template-columns: 1fr; } }
  .msg.removed { opacity: .55; border-left: 3px solid #dc2626; }
  button.scores { display: inline-flex; gap: 3px; padding: 0 4px; font-size: 11px; border-radius: 6px; }
  .sc.c { color: #2563eb; } .sc.p { color: #d97706; } .sc.e { color: #dc2626; }
  button.act { font-size: 11px; padding: 0 6px; border-radius: 999px; }
  .six, .panel { font-size: 11px; padding: 4px 6px; border: 1px solid var(--line); border-radius: 8px; margin: 3px 0; }
  .six-row { display: flex; flex-wrap: wrap; gap: 6px; } .six-row b { min-width: 52px; }
  .six-row.c { color: #2563eb; } .six-row.p { color: #d97706; } .six-row.e { color: #dc2626; }
  .prow { display: flex; gap: 6px; align-items: center; } .prow span { min-width: 76px; }
  button.tog { font-size: 11px; padding: 0 8px; border-radius: 999px; } button.tog.on { background: var(--accent); color: #fff; }
  button.tog.wide { display: block; margin-top: 4px; }
  details.ambition { font-size: 12px; margin-bottom: 4px; } details.ambition label { margin-right: 8px; white-space: nowrap; }
  .msg .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px; }
  `;
  document.head.appendChild(style);

  const hasIcon = new Map();           // author id -> true / false, so a missing picture is asked for once
  const READ_MORE_CHARS = 280;         // longer than this (or many lines) is folded behind "read more"
  const SHORT_CHARS = 90;

  // ---- links with a readable label -------------------------------------------------------------
  function linkLabel(url) {
    try {
      const u = new URL(url);
      const host = u.hostname.replace(/^www\./, "");
      const path = decodeURIComponent(u.pathname).replace(/\/+$/, "");
      if (!path || path === "/") return host;
      const last = path.split("/").filter(Boolean).pop() || "";
      const nice = last.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " ").trim();
      // A short readable ending (tinyurl.com/my-name, site.org/page) is kept; a long or opaque one is cut.
      if (nice && nice.length <= 28 && /[a-z]/i.test(nice)) return `${host}/${last.length <= 28 ? last : nice}`;
      return `${host}/…`;
    } catch { return url; }
  }

  window.renderBody = function (text) {
    const tokens = [];
    const keep = (html) => { tokens.push(html); return `\u0000${tokens.length - 1}\u0000`; };
    let src = String(text == null ? "" : text);
    // [label](https://…): the writer's own words as the label.
    src = src.replace(/\[([^\]\n]{1,80})\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) =>
      keep(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener nofollow">${escapeHtml(label)}</a>`));
    // A bare address: its host and a short readable ending, never the whole string.
    src = src.replace(/(https?:\/\/[^\s<]+)/g, (raw) => {
      const tail = (raw.match(/[.,;:!?)\]]+$/) || [""])[0];
      const url = tail ? raw.slice(0, -tail.length) : raw;
      return keep(`<a href="${escapeHtml(url)}" title="${escapeHtml(url)}" target="_blank" rel="noopener nofollow">${escapeHtml(linkLabel(url))}</a>`) + escapeHtml(tail);
    });
    // The tokens carry NUL marks, which escaping leaves alone; they are put back at the end.
    let out = escapeHtml(src);
    out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
    out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<i>$2</i>");
    out = out.replace(/~~([^~\n]+)~~/g, "<s>$1</s>");
    out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[Number(i)] || "");
    return out.replace(/\n/g, "<br />");
  };

  // ---- one message, in three lists -----------------------------------------------------------------
  const AX = [["verified", "V", "Verified"], ["trusted", "T", "Trusted"], ["interesting", "I", "Interesting"],
              ["boring", "B", "Boring"], ["suspected", "S", "Suspected"], ["malicious", "M", "Malicious"]];
  const AWARDS = ["verified", "trusted", "interesting"], REPORTS = ["boring", "suspected", "malicious"];
  let feed = { recent: [], priority: [], hidden: 0, viewerRole: "visitor" };
  const extra = new Map();            // a message the socket or our own post brought before the feed did
  let tab = "now", feedBusy = false, feedAt = 0;
  const fmt = (n) => (n > 0 ? "+" : "") + (Math.round(Number(n || 0) * 10) / 10);
  const hue = (s) => { let h = 0; for (const ch of String(s || "?")) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };

  // Read marks: kept in the browser. A read message is no longer highlighted but stays where it is.
  const readSet = new Set((() => { try { return JSON.parse(localStorage.getItem("laegos.read") || "[]"); } catch { return []; } })());
  const markRead = (id) => { readSet.add(id); try { localStorage.setItem("laegos.read", JSON.stringify([...readSet].slice(-500))); } catch { /* private mode */ } };
  const isHot = (m) => !m.info && !readSet.has(m.id) && m.scores && ((m.scores.common.score + m.scores.personal.score) >= 1 || (m.picks || 0) >= 1);

  function avatarHtml(m, size) {
    const letter = escapeHtml(String(m.display || m.author || "?").trim().charAt(0).toUpperCase() || "?");
    const img = (!m.author || hasIcon.get(m.author) === false) ? "" :
      `<img class="av" alt="" loading="lazy" data-author="${escapeHtml(m.author)}" src="/api/icon?id=${encodeURIComponent(m.author)}" />`;
    // The wrapper has its size whatever is inside, so the text never runs under a picture.
    return `<span class="avwrap ${size}" style="--h:${hue(m.author || m.display)}"><span class="letter">${letter}</span>${img}</span>`;
  }
  const isPoster = (t) => { const w = t.trim().split(/\s+/).filter(Boolean); return w.length >= 1 && w.length <= 4 && t.trim().length <= 40 && !/\n/.test(t); };

  async function sendAxis(target, axis, on) {
    const res = await fetch("/api/chat/axis", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ target, axis, on }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) flash(data.error || "That could not be set.");
    refreshFeed(true);
    return res.ok;
  }

  function sixHtml(m) {
    const s = m.scores;
    const row = (cls, title, f) => `<div class="six-row ${cls}"><b>${title}</b>` +
      AX.map(([k, l, full]) => `<span title="${full}">${l} ${f(k)}</span>`).join("") + `</div>`;
    return row("c", "common", (k) => (s.common.levels[k] || 0)) + row("p", "yours", (k) => (s.personal.levels[k] || 0)) +
      row("e", "enforced", (k) => (s.enforced[k] ? "●" : "○"));
  }

  function panelFor(m, group, own) {
    const box = document.createElement("div");
    box.className = "panel";
    // On your own message both groups are yours: Ambition may be positive or negative.
    const axes = own ? [...AWARDS, ...REPORTS] : (group === "awards" ? AWARDS : REPORTS);
    const title = own ? "Ambition" : (group === "awards" ? "Awards" : "Reports");
    box.innerHTML = `<b>${title}</b>`;
    for (const k of axes) {
      const full = own && k === "malicious" ? "Adult (set by you)" : AX.find((a) => a[0] === k)[2];
      const row = document.createElement("div");
      row.className = "prow";
      row.innerHTML = `<span>${full}</span>`;
      const scopes = own ? [["post", m.id, m.mine]] : [["post", m.id, m.mine], ["person", `user:${m.author}`, m.author_mine]];
      for (const [label, target, list] of scopes) {
        if (!m.author && label === "person") continue;
        const b = document.createElement("button");
        b.type = "button";
        const active = (list || []).includes(k);
        b.className = "tog" + (active ? " on" : "");
        b.textContent = label;
        b.onclick = async () => { const on = !b.classList.contains("on"); if (await sendAxis(target, k, on)) b.classList.toggle("on", on); };
        row.appendChild(b);
      }
      box.appendChild(row);
    }
    const role = feed.viewerRole;
    if (group === "awards" && !own && m.author && ["owner", "admin", "power"].includes(role)) {
      const give = (r, text) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "tog wide"; b.textContent = text;
        b.onclick = async () => {
          const res = await fetch("/api/role/set", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ target: m.author, role: r }) });
          const d = await res.json().catch(() => ({}));
          flash(res.ok ? "Done." : (d.error || "Not allowed."));
        };
        box.appendChild(b);
      };
      give("power", "Set as power user");
      if (role === "owner") { give("admin", "Set as administrator"); give("none", "Remove role"); }
    }
    return box;
  }

  window.messageNode = function (m) {
    const text = String(m.text || m.body || "");
    const poster = isPoster(text);
    const short = poster || (text.length <= SHORT_CHARS && (text.match(/\n/g) || []).length < 2);
    const folds = text.length > READ_MORE_CHARS || (text.match(/\n/g) || []).length > 4 || Boolean(m.info && text.length > 120);
    const own = Boolean(identity.user && m.author && m.author === identity.user);
    const el = document.createElement("div");
    el.className = "msg " + (poster ? "is-poster" : short ? "is-short" : "is-long") + (m.removed ? " removed" : "");
    el.dataset.id = m.id;
    const who = m.display || m.author || "visitor";
    const thumbUrl = `/api/chat/thumb?id=${encodeURIComponent(m.id)}`;
    el.innerHTML =
      `<div class="row">${avatarHtml(m, poster ? "big" : short ? "mid" : "small")}<div class="main">` +
      `<div class="head"><span class="who">${escapeHtml(who)}</span>${m.handle ? `<span class="handle">@${escapeHtml(m.handle)}</span>` : ""}<span class="when">${when(m.at)}</span>` +
      (m.removed ? ` <span class="flag">removed, you see it as an administrator</span>` : "") +
      (m.scores ? ` <button type="button" class="scores" title="Scores: common, yours, enforced. Click for the six.">` +
        `<span class="sc c">${fmt(m.scores.common.score)}</span><span class="sc p">${fmt(m.scores.personal.score)}</span>` +
        `<span class="sc e">${Object.values(m.scores.enforced || {}).filter(Boolean).length ? "⛔" : "0"}</span></button>` : "") +
      (isHot(m) ? ` <button type="button" class="readx" title="Read: it stays in its place, no longer highlighted">x</button>` : "") +
      (m.picks || (identity.user && !own) ? ` <button type="button" class="pickb${m.my_pick ? " on" : ""}" title="Your one pick of the day: the message you find interesting today. The highlighter favours it.">★${m.picks ? " " + m.picks : ""}</button>` : "") +
      (m.info ? ` <span class="flag">info</span>` : "") +
      (m.audience ? ` <span class="flag aud" title="Only these people can see it">${m.audience.private
        ? "&#128274; to " + (m.audience.to.length ? m.audience.to.map((h) => "@" + escapeHtml(h)).join(" ") : "the channel owner")
        : "hidden from " + m.audience.avoid.map((h) => "@" + escapeHtml(h)).join(" ")}</span>` : "") +
      (identity.user ? ` <button type="button" class="act" data-g="awards">${own ? "Ambition" : "Awards"} ▾</button>` +
        (own ? "" : ` <button type="button" class="act" data-g="reports">Reports ▾</button>`) : "") +
      `</div><div class="slot"></div>` +
      `<div class="said ${short ? "short" : "long"}">` +
      (m.thumb ? `<a href="${thumbUrl}" target="_blank" rel="noopener"><img class="thumb" loading="lazy" alt="" src="${thumbUrl}" /></a>` : "") +
      `<div class="body${folds ? " folded" : ""}">${renderBody(text)}</div></div>` +
      (folds ? `<button type="button" class="more" aria-expanded="false">read more ▾</button>` : "") +
      `</div></div>`;
    if (isHot(m)) el.classList.add("hot");
    if (m.info) el.classList.add("info");
    const pb = el.querySelector(".pickb");
    if (pb) pb.onclick = async () => {
      if (!identity.user || own) return;
      const res = await fetch("/api/chat/pick", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ target: m.id, on: !m.my_pick }) });
      if (!res.ok) { const d = await res.json().catch(() => ({})); flash(d.error || "That could not be set."); }
      refreshFeed(true);
    };
    const rx = el.querySelector(".readx");
    if (rx) rx.onclick = () => { markRead(m.id); el.classList.remove("hot"); rx.remove(); };
    const slot = el.querySelector(".slot");
    const sc = el.querySelector(".scores");
    if (sc) sc.onclick = () => {
      if (slot.dataset.k === "six") { slot.innerHTML = ""; slot.dataset.k = ""; return; }
      slot.innerHTML = `<div class="six">${sixHtml(m)}</div>`; slot.dataset.k = "six";
    };
    for (const b of el.querySelectorAll(".act")) b.onclick = () => {
      const g = b.dataset.g;
      if (slot.dataset.k === g) { slot.innerHTML = ""; slot.dataset.k = ""; return; }
      slot.innerHTML = ""; slot.appendChild(panelFor(m, g, own)); slot.dataset.k = g;
    };
    const av = el.querySelector("img.av");
    if (av) {
      av.onload = () => { hasIcon.set(m.author, true); const l = av.parentNode.querySelector(".letter"); if (l) l.style.visibility = "hidden"; };
      av.onerror = () => { hasIcon.set(m.author, false); av.remove(); };
    }
    const more = el.querySelector(".more");
    if (more) more.onclick = () => {
      const body = el.querySelector(".body");
      const open = body.classList.toggle("open");
      more.textContent = open ? "show less ▴" : "read more ▾";
      more.setAttribute("aria-expanded", String(open));
    };
    return el;
  };

  // ---- the log: two tabs ---------------------------------------------------------------------------
  const limits = { time: 40, prio: 40, all: 120 };
  function scroller() { return $("#scroller") || $("#log"); }
  // One scroller holds the conversation, the notes and the input line; the input line sticks to the bottom
  // and everything above it (notes, name row, tools) scrolls away behind it. The two columns share the scroll.
  function layout() {
    const log = $("#log");
    if (!log || $("#scroller")) return;
    const box = document.createElement("div");
    box.id = "scroller";
    log.parentNode.insertBefore(box, log);
    const main = document.createElement("div"); main.id = "mainCol";
    const side = document.createElement("aside"); side.id = "side";
    box.appendChild(side); box.appendChild(main);
    main.appendChild(log);
    const say = $("#say"), sign = $("#signin"), me = $("#meRow");
    const row = document.createElement("div"); row.className = "inputrow";
    for (const id of ["myAvatar", "myNameText", "body", "sendBtn", "profileLink", "linksLink", "fsBtn"]) { const el = $("#" + id); if (el) row.appendChild(el); }
    if (say) say.appendChild(row);
    const row2 = document.createElement("div"); row2.className = "inputrow";
    const form = $("#signinForm"); if (form && sign) { row2.appendChild(form); sign.appendChild(row2); }
    if (me) main.appendChild(me);
    if (say) main.appendChild(say);
    if (sign) main.appendChild(sign);
    // The name row opens with a click on your name or picture, and closes when you are done.
    const toggle = () => { if (identity.user && $("#meRow")) $("#meRow").classList.toggle("open"); };
    $("#myAvatar").addEventListener("click", toggle); $("#myNameText").addEventListener("click", toggle);
    // After about half a page upwards an arrow appears; it takes you smoothly back to the newest message.
    const arrow = document.createElement("button");
    arrow.id = "toLatest"; arrow.type = "button"; arrow.hidden = true; arrow.textContent = "\u2193 Latest"; arrow.title = "Back to the newest message";
    arrow.onclick = () => box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
    document.body.appendChild(arrow);
    let ticking = false;
    box.addEventListener("scroll", () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => { ticking = false; arrow.hidden = box.scrollHeight - box.scrollTop - box.clientHeight < box.clientHeight * 0.6; });
    }, { passive: true });
  }
  function shell() {
    layout();
    const log = $("#log");
    if (!log || log.querySelector(".tabs")) return;
    log.innerHTML =
      `<div class="tabs"><button type="button" data-tab="now" title="Chronological and selected, side by side">CE / AD</button>` +
      `<button type="button" data-tab="all" title="Chronological only">BCE</button><span class="roleNote"></span></div>` +
      `<div class="pane two" id="viewNow"><section><h4>BC</h4><button type="button" class="showmore" data-col="time">Show more</button><div class="col" id="colTime"></div></section>` +
      `<section><h4>AD</h4><button type="button" class="showmore" data-col="prio">Show more</button><div class="col" id="colPrio"></div></section></div>` +
      `<div class="pane" id="viewAll"><button type="button" class="showmore" data-col="all">Show more</button><div class="col" id="colAll"></div></div>`;
    for (const b of log.querySelectorAll(".tabs button")) b.onclick = () => { tab = b.dataset.tab; showTab(); repaintLog(true); };
    for (const b of log.querySelectorAll(".showmore")) b.onclick = () => { limits[b.dataset.col] += 40; repaintLog(false); };
    // Three heights: low (a line or two), standard (about 60 % of the screen), long (several screens).
    const sizes = document.createElement("span");
    sizes.className = "sizes"; sizes.title = "How tall the chat is";
    sizes.innerHTML = `<button type="button" data-size="low" title="Low: only the last lines">▁</button>` +
      `<button type="button" data-size="standard" title="Standard: about 60 % of the screen">▃</button>` +
      `<button type="button" data-size="long" title="Long: several screens, to scroll the whole conversation">█</button>`;
    log.querySelector(".tabs").insertBefore(sizes, log.querySelector(".roleNote"));
    for (const b of sizes.querySelectorAll("button")) b.onclick = () => setSize(b.dataset.size);
    setSize(localStorage.getItem("laegos.size") || "standard", true);
    // Rooms live in the side pane; under the tabs a line holds the topic and what you may do with this room.
    const bar = document.createElement("div"); bar.id = "roomBar";
    log.querySelector(".tabs").after(bar);
    paintRooms(); refreshRooms();
    showTab();
  }
  // ---- rooms ---------------------------------------------------------------------------------------
  let rooms = [{ name: "lobby", topic: "" }], roomMode = "", roomsAt = 0;
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
  async function refreshRooms() {
    try { const list = await (await post("/api/rooms")).json(); if (Array.isArray(list)) { rooms = list; paintRooms(); } } catch { /* later */ }
    roomsAt = Date.now();
  }
  function switchRoom(name) {
    try { localStorage.setItem("laegos_room", name); } catch { /* private mode */ }
    try { history.replaceState(null, "", location.pathname + "?room=" + encodeURIComponent(name)); } catch { /* none */ }   // the room is linkable
    feed = { recent: [], priority: [], hidden: 0, viewerRole: feed.viewerRole };
    extra.clear(); allMessages = []; limits.time = limits.prio = 40; limits.all = 120;
    try { if (ws) ws.close(); } catch { /* closed */ }
    ws = null; connect();
    roomMode = ""; paintRooms(); repaintLog(true); refreshFeed(true);
  }
  let customOpen = false, customNote = "";
  const KIND_ORDER = { free: 0, owned: 1, gathering: 2, coffee: 3, meta: 4 };
  function sideOpen() { const v = localStorage.getItem("laegos.pane"); return v ? v === "open" : window.innerWidth >= 700; }
  function paintSide() {
    const side = $("#side");
    if (!side) return;
    const cur = currentRoom();
    const open = sideOpen();
    // The most important rooms at the bottom, nearest the writing line; the busier of two equals lower still.
    const list = rooms.slice().sort((x, y) => (KIND_ORDER[x.kind] ?? 0) - (KIND_ORDER[y.kind] ?? 0) || (x.active || 0) - (y.active || 0));
    if (!list.some((r) => r.name === cur)) list.unshift({ name: cur, title: cur, kind: "free", active: 0 });
    const html = `<h5>Channels</h5>` + list.map((r) =>
      `<button type="button" class="room ${r.name === cur ? "on" : ""} ${r.official ? "official" : ""} ${r.kind === "meta" ? "meta" : ""}" data-room="${escapeHtml(r.name)}" title="${escapeHtml(r.title || r.name)}">` +
      `<span>${escapeHtml(r.title || r.name)}</span>${r.active ? `<span class="n">${r.active}</span>` : ""}</button>`).join("") +
      (customOpen ? `<input id="customName" maxlength="57" placeholder="any name, or username/name" /> <button type="button" id="customGo">Open</button> <button type="button" id="customCancel">Cancel</button> <span id="customNote">${escapeHtml(customNote)}</span>`
        : `<button type="button" class="room custom" id="customOpen">Custom room…</button>`) +
      `<h5>People</h5><div id="sideUsers"></div>` +
      `<button type="button" id="sideToggle" title="${open ? "Hide channels and users" : "Show channels and users"}">${open ? "« Hide channels and users" : "»"}</button>`;
    if (side.dataset.html !== html) {
      const keepUsers = $("#sideUsers") ? $("#sideUsers").innerHTML : "";
      side.dataset.html = html; side.innerHTML = html;
      const u = $("#sideUsers"); if (u && keepUsers) u.innerHTML = keepUsers;
      for (const b of side.querySelectorAll("button.room[data-room]")) b.onclick = () => switchRoom(b.dataset.room);
      const on = (id, f) => { const e = $("#" + id); if (e) e.onclick = f; };
      on("customOpen", () => { customOpen = true; customNote = ""; paintSide(); const i = $("#customName"); if (i) i.focus(); });
      on("customCancel", () => { customOpen = false; paintSide(); });
      on("customGo", openCustom);
      const i = $("#customName"); if (i) i.addEventListener("keydown", (e) => { if (e.key === "Enter") openCustom(); });
      on("sideToggle", () => { try { localStorage.setItem("laegos.pane", sideOpen() ? "closed" : "open"); } catch { /* none */ } side.dataset.html = ""; paintSide(); });
    }
    side.classList.toggle("closed", !open);
  }
  async function openCustom() {
    const name = ($("#customName").value || "").trim().toLowerCase();
    if (!name) return;
    if (!identity.user) { customNote = "Sign in to open a room."; lastSide(); return; }
    const res = await post("/api/room/create", { name }); const d = await res.json().catch(() => ({}));
    if (!res.ok) { customNote = d.error || "Not opened."; lastSide(); return; }
    customOpen = false; customNote = "";
    await refreshRooms(); switchRoom(d.name || name);
  }
  function lastSide() { const s = $("#side"); if (s) s.dataset.html = ""; paintSide(); }
  function paintRooms() {
    const bar = $("#roomBar");
    if (!bar) return;
    paintSide();
    const cur = currentRoom();
    const room = rooms.find((r) => r.name === cur) || { name: cur, topic: "", title: cur };
    let html;
    if (roomMode === "topic") {
      html = `<input id="topicIn" maxlength="200" value="${escapeHtml(room.topic || "")}" /> <button type="button" id="topicSave">Save topic</button> <button type="button" id="roomCancel">Cancel</button> <span id="roomNote"></span>`;
    } else {
      html = `<b>${escapeHtml(room.title || cur)}</b> ` + (room.topic ? `<span class="topic">${escapeHtml(room.topic)}</span> ` : "") +
        (identity.user && !room.official ? `<button type="button" id="topicEdit">Edit topic</button> <button type="button" id="roomDel">Remove room</button> ` : "") +
        (cur !== "lobby" ? `<button type="button" id="roomLink">Copy link</button>` : "");
    }
    if (bar.dataset.html !== html) {
      bar.dataset.html = html; bar.innerHTML = html;
      const on = (id, f) => { const e = $("#" + id); if (e) e.onclick = f; };
      const say = (t) => { const n = $("#roomNote"); if (n) n.textContent = t; };
      on("roomCancel", () => { roomMode = ""; paintRooms(); });
      on("topicEdit", () => { roomMode = "topic"; paintRooms(); });
      on("roomLink", () => { navigator.clipboard && navigator.clipboard.writeText(location.origin + "/chat?room=" + encodeURIComponent(cur)).then(() => flash("Link copied.")).catch(() => flash(location.origin + "/chat?room=" + cur)); });
      on("topicSave", async () => {
        const res = await post("/api/room/topic", { name: cur, topic: $("#topicIn").value }); const d = await res.json().catch(() => ({}));
        if (!res.ok) { say(d.error || "Not saved."); return; }
        roomMode = ""; await refreshRooms(); bar.dataset.html = ""; paintRooms();
      });
      on("roomDel", async () => {
        if (!confirm("Remove this room and everything said in it?")) return;
        const res = await post("/api/room/delete", { name: cur }); const d = await res.json().catch(() => ({}));
        if (!res.ok) { flash(d.error || "Not removed."); return; }
        await refreshRooms(); switchRoom("lobby");
      });
    }
  }
  function setSize(mode, quiet) {
    if (!["low", "standard", "long"].includes(mode)) mode = "standard";
    const root = document.documentElement;
    root.classList.remove("sz-low", "sz-standard", "sz-long");
    root.classList.add("sz-" + mode);
    root.classList.toggle("framed", window.top !== window);
    try { localStorage.setItem("laegos.size", mode); } catch { /* private mode */ }
    for (const b of document.querySelectorAll(".sizes button")) b.classList.toggle("on", b.dataset.size === mode);
    // The page that holds the frame sets the frame's height (see NEOCITIES.md).
    if (window.top !== window) try { window.parent.postMessage({ laegos: "size", mode }, "*"); } catch { /* none */ }
    if (!quiet) repaintLog(true);
  }
  function showTab() {
    const log = $("#log");
    for (const b of log.querySelectorAll(".tabs button")) b.classList.toggle("on", b.dataset.tab === tab);
    $("#viewNow").hidden = tab !== "now";
    $("#viewAll").hidden = tab !== "all";
  }

  function merged() {
    const seen = new Set(feed.recent.map((m) => m.id));
    const list = feed.recent.slice();
    for (const m of [...extra.values(), ...allMessages]) if (m && m.id && !seen.has(m.id)) { seen.add(m.id); list.push({ ...m, text: m.text || m.body || "", at: m.at || m.createdAt || Date.now() }); }
    return list.sort((a, b) => (a.at || 0) - (b.at || 0));
  }

  // A column keeps its message nodes: a node is rebuilt only when what it shows has changed, and moved only
  // when it is out of place. A poll that brings nothing new touches nothing, so nothing flickers or jumps.
  const colState = new WeakMap();
  const sig = (m) => JSON.stringify([m.id, m.text || m.body, m.display, m.handle, m.thumb, m.removed, m.info, m.picks, m.my_pick,
    m.mine, m.author_mine, m.scores && [m.scores.common.score, m.scores.personal.score, m.scores.common.levels,
    m.scores.personal.levels, Object.values(m.scores.enforced || {}).join("")], identity.user,
    feed.viewerRole, Boolean(isHot(m))]);
  function carry(from, to) {
    const body = from.querySelector(".body"), more = to.querySelector(".more");
    if (body && body.classList.contains("open")) { const nb = to.querySelector(".body"); if (nb) nb.classList.add("open"); if (more) more.textContent = "show less ▴"; }
    const k = from.querySelector(".slot").dataset.k;
    if (k) { const b = to.querySelector(k === "six" ? ".scores" : `.act[data-g="${k}"]`); if (b) b.click(); }
  }
  function fill(col, list, stick, emptyText) {
    if (!col) return;
    let st = colState.get(col);
    if (!st) { st = new Map(); colState.set(col, st); col.innerHTML = ""; }
    if (!list.length) {
      if (!col.querySelector(".hint")) { col.innerHTML = `<p class="hint">${emptyText}</p>`; st.clear(); }
      return;
    }
    const hint = col.querySelector(".hint"); if (hint) hint.remove();
    const near = col.scrollHeight - col.scrollTop - col.clientHeight < 90;
    const top = col.scrollTop;
    const keep = new Set();
    let prev = null, changed = false;
    for (const m of list) {
      const s = sig(m);
      let e = st.get(m.id);
      if (!e || e.sig !== s) {
        const node = messageNode(m);
        if (e && e.node.parentNode === col) { carry(e.node, node); col.replaceChild(node, e.node); }
        e = { sig: s, node };
        st.set(m.id, e);
        changed = true;
      }
      keep.add(m.id);
      const want = prev ? prev.nextSibling : col.firstChild;
      if (e.node !== want) { col.insertBefore(e.node, want); changed = true; }
      prev = e.node;
    }
    for (const [id, e] of st) if (!keep.has(id)) { e.node.remove(); st.delete(id); changed = true; }
    return;
  }

  window.repaintLog = function (stick) {
    shell();
    const sc = scroller();
    const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140;
    const all = merged();
    const note = $("#log .roleNote");
    const roleText = feed.viewerRole && !["visitor", "user"].includes(feed.viewerRole) ? `you are: ${feed.viewerRole}` : "";
    if (note && note.textContent !== roleText) note.textContent = roleText;
    const more = (col, total) => { const b = document.querySelector(`.showmore[data-col="${col}"]`); if (b) b.hidden = total <= limits[col]; };
    if (tab === "all") {
      fill($("#colAll"), all.slice(-limits.all), "bottom", "Nothing has been said yet.");
      more("all", all.length);
    } else {
      const have = new Set(feed.priority.map((m) => m.id));
      const prio = feed.priority.concat(all.filter((m) => !have.has(m.id)));
      fill($("#colTime"), all.slice(-limits.time), "bottom", "No messages yet. Say something.");
      fill($("#colPrio"), prio.slice(0, limits.prio).reverse(), "bottom", "Nothing to prioritise yet.");
      more("time", all.length); more("prio", prio.length);
    }
    if (stick === true || near) sc.scrollTop = sc.scrollHeight;
  };

  window.addMessage = function (m) {
    if (!m || !m.id) return;
    extra.set(m.id, { ...m, at: m.at || m.createdAt || Date.now(), text: m.text || m.body || "" });
    repaintLog(true);
    refreshFeed(true);
  };

  async function refreshFeed(force) {
    if (feedBusy || (!force && Date.now() - feedAt < 1500)) return;
    feedBusy = true;
    try {
      const res = await fetch("/api/chat/feed", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ room: currentRoom(), window: 2592000 }) });
      const data = await res.json();
      if (data && Array.isArray(data.recent)) {
        feed = data;
        for (const m of data.recent) extra.delete(m.id);
        repaintLog(false);
      }
    } catch { /* the next poll will do */ } finally { feedBusy = false; feedAt = Date.now(); }
  }
  window.requestHistory = () => refreshFeed(true);
  // Leading recipient tags (@name&whisper, @name&avoid, &whisper) stay in the next draft until the writer removes them.
  const TAGRE = /^(?:(?:@[a-z0-9-]{2,24})+&(?:whisper|avoid)|&(?:whisper|avoid))$/i;
  function leadingTags(text) {
    const out = [];
    for (const w of String(text).trim().split(/\s+/)) { if (TAGRE.test(w)) out.push(w); else break; }
    return out.join(" ");
  }
  function audiencePreview(text) {
    const words = String(text).trim().split(/\s+/).filter(Boolean);
    const tags = [];
    let i = 0, j = words.length - 1;
    while (i <= j && TAGRE.test(words[i])) tags.push(words[i++]);
    while (j >= i && TAGRE.test(words[j])) tags.push(words[j--]);
    if (!tags.length) return "";
    const to = [], avoid = [];
    let owner = false;
    for (const t of tags) {
      const m = /^((?:@[a-z0-9-]+)+)&(whisper|avoid)$/i.exec(t);
      if (!m) { if (/whisper/i.test(t)) owner = true; continue; }
      const names = m[1].toLowerCase().split("@").filter(Boolean);
      (m[2].toLowerCase() === "whisper" ? to : avoid).push(...names);
    }
    if (to.length || owner) return "\u{1F512} Only you and " + (to.length ? to.map((h) => "@" + h).join(" ") : "the channel owner") + " will see this.";
    return avoid.length ? "Everyone except " + avoid.map((h) => "@" + h).join(" ") + " will see this." : "";
  }
  function updateAudience() {
    const el = $("#audPreview"), box = $("#body");
    if (el && box) { const t = audiencePreview(box.value); if (el.textContent !== t) el.textContent = t; }
  }
  const ambitionBits = () => [...document.querySelectorAll("#ambition input:checked")].map((i) => i.value);

  window.sendMessage = async function (e) {
    if (e) e.preventDefault();
    const box = $("#body");
    const text = box.value.trim();
    if (!text && !pendingClip) return;
    if (!identity.user) { paintSignedIn(false); return; }
    const note = $("#meNote");
    const ambition = ambitionBits();
    const carry = leadingTags(text);
    box.value = "";
    paintSend();
    growBox();
    try {
      const res = await fetch("/api/chat/post", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ room: currentRoom(), text, image: pendingClip, handles: handlesIn(text), ambition }),
      });
      const data = await res.json().catch(() => ({}));
      if (data && data.id) {
        pendingClip = null;
        $("#clipPeek").hidden = true; $("#clipPeek").src = ""; $("#clipClear").hidden = true; $("#clipInput").value = "";
        for (const i of document.querySelectorAll("#ambition input")) i.checked = false;
        addMessage({ ...data, display: data.display || identity.display, author: data.author || identity.user });
        if (carry) { box.value = carry + " "; paintSend(); growBox(); updateAudience(); }
        return;
      }
      box.value = text; paintSend(); growBox();
      if (res.status === 401) { await identify(); }
      if (note) note.textContent = data.error || "The message could not be sent.";
      flash(data.error || "The message could not be sent.");
    } catch {
      box.value = text; paintSend(); growBox();
      flash("Your connection dropped before the answer came. Your words are still in the box.");
    }
  };

  // Ambition: the bits you set on your own words before they are posted.
  (function () {
    const form = $("#say");
    if (!form || $("#ambition")) return;
    const d = document.createElement("details");
    d.id = "ambition"; d.className = "ambition";
    d.innerHTML = `<summary title="Set bits on your own message before it is posted">Ambition</summary>` +
      AX.map(([k, , full]) => `<label><input type="checkbox" value="${k}" /> ${k === "malicious" ? "Adult" : full}</label>`).join("");
    form.prepend(d);
    const prev = document.createElement("div");
    prev.id = "audPreview"; prev.setAttribute("aria-live", "polite");
    form.insertBefore(prev, form.querySelector(".inputrow") || null);
    $("#body").addEventListener("input", updateAudience);
  })();

  // ---- name and picture: up to 256 KB, saved in two calls ---------------------------------------
  const PICTURE_MAX = 256 * 1024;
  const label = document.querySelector('label[for="myIcon"]');
  if (label) label.title = "A picture, at most 256 KB";

  function readBase64(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.readAsDataURL(file);
    });
  }
  async function say(res) { try { return await res.json(); } catch { return {}; } }

  // Capture phase: this runs instead of the older handler, which refused anything over 24 KB.
  document.addEventListener("submit", async (e) => {
    if (!e.target || e.target.id !== "meRow") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const note = $("#meNote");
    if (!identity.user) { note.textContent = "Sign in first."; return; }
    const name = $("#myNameInput").value.trim();
    const file = $("#myIcon").files[0];
    const handle = ($("#myHandle") && $("#myHandle").value.trim()) || "";
    const mineNow = savedMe();
    const handleChanged = handle && handle.toLowerCase() !== String(mineNow.handle || "").toLowerCase();
    if (!name && !file && !handleChanged) { note.textContent = "Write a name or a username, or choose a picture."; return; }
    // Changing who you are is a different act from writing a message: it asks for a code you must read and type.
    const nameChanged = Boolean(name && identity.display && identity.display !== "you" && name !== identity.display);
    if ((nameChanged || (handleChanged && mineNow.handle)) && window.__codeOk !== true) {
      const code = String(100 + Math.floor(Math.random() * 900));
      note.innerHTML = `To change your name or username type <b>${code}</b>: <input id="confirmCode" size="4" inputmode="numeric" autocomplete="off" /> <button type="button" id="confirmBtn">Confirm</button>`;
      $("#confirmBtn").onclick = () => {
        if ($("#confirmCode").value.trim() === code) { window.__codeOk = true; $("#meRow").requestSubmit(); }
        else { $("#confirmCode").value = ""; $("#confirmCode").placeholder = "again"; }
      };
      return;
    }
    window.__codeOk = false;
    note.textContent = "Saving…";
    try {
      if (name) {
        const res = await fetch("/api/name", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, room: currentRoom() }) });
        const data = await say(res);
        if (!res.ok) { note.textContent = data.error || "The name could not be saved."; return; }
        identity.display = name;
        $("#whoami").textContent = name;
        keepMe({ user: identity.user, display: name });
      }
      if (handleChanged) {
        const res = await fetch("/api/username", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle }) });
        const data = await say(res);
        if (!res.ok) { note.textContent = data.error || "The username could not be saved."; return; }
        keepMe({ handle: data.handle }); $("#myHandle").value = data.handle;
      }
      if (file && file.size > PICTURE_MAX) {
        // The name is saved already: a picture that is too large does not take it back.
        $("#myIcon").value = ""; paintMe(); requestPresence(); requestHistory();
        note.textContent = `Name saved. The picture is ${Math.round(file.size / 1024)} KB: 256 KB is the most.`;
        return;
      }
      if (file) {
        const res = await fetch("/api/icon/save", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ bytes: await readBase64(file), mime: file.type }) });
        const data = await say(res);
        if (!res.ok) { paintMe(); note.textContent = "Saved, but not the picture: " + (data.error || "it could not be saved."); return; }
        identity.iconAt = Date.now();
        hasIcon.delete(identity.user);
        $("#myIcon").value = "";
      }
      paintMe();
      note.textContent = "Saved."; setTimeout(() => { const m = $("#meRow"); if (m) m.classList.remove("open"); }, 700);
      requestPresence();
      requestHistory();
    } catch { note.textContent = "Your connection dropped before the answer came. Try again."; }
  }, true);

  // Choosing a picture saves it: no second press.
  $("#myIcon").addEventListener("change", () => {
    const file = $("#myIcon").files[0], note = $("#meNote");
    if (!file) return;
    if (file.size > PICTURE_MAX) {                          // told at once, before anything is sent
      note.textContent = `That picture is ${Math.round(file.size / 1024)} KB. 256 KB is the most.`;
      $("#myIcon").value = ""; return;
    }
    // Shown on the button at once; the saved one comes back if saving fails.
    const url = URL.createObjectURL(file);
    $("#myAvatar").innerHTML = ""; const img = new Image(); img.alt = ""; img.src = url; $("#myAvatar").appendChild(img);
    note.textContent = `Picture chosen: ${Math.round(file.size / 1024)} KB. Saving…`;
    $("#meRow").requestSubmit();
  });

  // ---- who I am: kept, so a name and a picture are permanent ----------------------------------------
  const ME_KEY = "laegos.me";
  const savedMe = () => { try { return JSON.parse(localStorage.getItem(ME_KEY) || "{}"); } catch { return {}; } };
  const keepMe = (patch) => { try { localStorage.setItem(ME_KEY, JSON.stringify({ ...savedMe(), ...patch })); } catch { /* private mode */ } };
  let meLoaded = null;
  async function ensureMe() {
    if (!identity.user || meLoaded === identity.user) return;
    meLoaded = identity.user;
    let me = {};
    try { me = await (await fetch("/api/whoami", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json(); } catch { /* offline */ }
    const mine = savedMe();
    // The server lost the name (a slow start, a restore): say it again from here, once.
    if (!me.display && mine.display && mine.user === identity.user) {
      fetch("/api/name", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: mine.display, room: currentRoom() }) }).catch(() => {});
      identity.display = mine.display; $("#whoami").textContent = mine.display;
    } else if (me.display) keepMe({ user: identity.user, display: me.display });
    if (me.handle) { keepMe({ handle: me.handle }); const h = $("#myHandle"); if (h && !h.value) h.value = me.handle; }
    applyName(me.display);
  }
  // The name the server (or this browser) knows goes everywhere the name is shown, and into the box.
  function applyName(name) {
    if (!identity.user || !name || name === identity.user || name === "signed in") return;
    identity.display = name;
    const w = $("#whoami"); if (w) w.textContent = name;
    const input = $("#myNameInput");
    if (input && !input.dataset.touched && document.activeElement !== input) input.value = name;
    paintMe();
  }
  let healTries = 0;
  async function healName() {
    if (!identity.user) return;
    const input = $("#myNameInput");
    if (identity.display && identity.display !== "you") { applyName(identity.display); return; }
    const mine = savedMe();
    if (mine.user === identity.user && mine.display) applyName(mine.display);      // at once, from this browser
    if (healTries++ >= 12) return;
    try {
      const me = await (await fetch("/api/whoami", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
      if (me && me.display) { keepMe({ user: identity.user, display: me.display }); applyName(me.display); }
    } catch { /* the next tick */ }
  }
  { const i = $("#myNameInput"); if (i) i.addEventListener("input", () => { i.dataset.touched = "1"; }); }

  (function controls() {
    const who = $("#whoami");
    if (who && !$("#signOutBtn")) {
      const sel = document.createElement("select");
      sel.id = "statusSel"; sel.title = "Your status"; sel.hidden = true;
      sel.innerHTML = `<option value="active">Active</option><option value="visible">Visible</option><option value="invisible">Invisible</option>`;
      sel.value = localStorage.getItem("laegos.status") || "active";
      sel.onchange = () => {
        localStorage.setItem("laegos.status", sel.value);
        identity.presenceVisible = sel.value !== "invisible";
        fetch("/api/visibility", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ presenceVisible: sel.value !== "invisible" }) }).then(() => requestPresence()).catch(() => {});
      };
      const out = document.createElement("button");
      out.type = "button"; out.id = "signOutBtn"; out.textContent = "Sign out"; out.hidden = true;
      out.onclick = async () => {
        try { await fetch("/api/whoami/clear", { method: "POST" }); } catch { /* it will be gone anyway */ }
        meLoaded = null; location.reload();
      };
      who.after(sel, out);
    }
    const row = $("#meRow");
    if (row && !$("#myHandle")) {
      const h = document.createElement("input");
      h.type = "text"; h.id = "myHandle"; h.maxLength = 24; h.placeholder = "username, unique (@name)"; h.autocomplete = "username";
      $("#myNameInput").after(h);
    }
  })();
  function paintControls() {
    const on = Boolean(identity.user);
    const sel = $("#statusSel"), out = $("#signOutBtn");
    if (sel) sel.hidden = !on;
    if (out) out.hidden = !on;
    if (on) { ensureMe(); healName(); }
  }

  // ---- inside a frame (spireason.neocities.org) ---------------------------------------------------
  // A browser may keep the frame's cookie away from it. The page says so and offers the two ways out:
  // allow it for this frame, or open the chat in its own window.
  async function frameCookies() {
    if (window.top === window) return;
    const panel = $("#signin");
    if (!panel || $("#frameNote")) return;
    const note = document.createElement("p");
    note.className = "hint"; note.id = "frameNote";
    note.innerHTML = 'This chat sits inside another page. ' +
      '<a class="btn" href="https://spireason.neocities.org/" target="_blank" rel="noopener">Open Website</a>' +
      '<a class="btn" href="https://spireason.neocities.org/chat/" target="_blank" rel="noopener">Open Website Full Chat</a>' +
      (document.requestStorageAccess ? '<a class="btn" href="#" id="allowCookies">Allow sign-in here</a>' : "");
    note.id = "frameNote"; panel.insertBefore(note, panel.firstChild);
    $("#allowCookies").onclick = async (e) => {
      e.preventDefault();
      try {
        if (document.requestStorageAccess) await document.requestStorageAccess();
        await identify();
        connect();
        requestHistory();
      } catch { flash("This browser refuses it here. Use Open Website Full Chat."); }
    };
    try {
      // Already allowed before (a granted permission): take it without asking.
      if (document.hasStorageAccess && !(await document.hasStorageAccess()) && document.requestStorageAccess) {
        await document.requestStorageAccess().then(() => { identify().then(() => { connect(); requestHistory(); }); }).catch(() => {});
      }
    } catch { /* the link above remains */ }
  }
  frameCookies();

  // ---- who is a person: a test the page runs by itself, no click asked ----------------------------
  // A real visitor moves, types, touches or scrolls; a hidden field stays empty; the browser does not
  // say it is automated. Only then is an anonymous visitor shown. Until then they count as "maybe a robot".
  (function humanTest() {
    const t0 = Date.now();
    const trap = document.createElement("input");           // a field no person can see: a script fills it
    trap.type = "text"; trap.name = "website"; trap.tabIndex = -1; trap.autocomplete = "off"; trap.setAttribute("aria-hidden", "true");
    trap.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;opacity:0";
    document.body.appendChild(trap);
    let events = 0, sent = false;
    const seen = (e) => { if (e.isTrusted && Date.now() - t0 > 1200) events += 1; };
    for (const name of ["pointermove", "pointerdown", "keydown", "touchstart", "wheel", "scroll"]) {
      window.addEventListener(name, seen, { passive: true, capture: true });
    }
    setInterval(() => {
      if (sent || identity.user) return;
      const person = events >= 2 && !trap.value && !navigator.webdriver;
      if (person && typeof ws !== "undefined" && ws && ws.readyState === 1) {
        try { ws.send(JSON.stringify({ type: "human" })); sent = true; } catch { /* next time */ }
      }
    }, 2000);
  })();
  // The count of guesses is named for what it is.
  let othersOpen = false, lastHere = "";
  const askedRender = window.renderPresence;
  window.renderPresence = function (p) {
    const out = askedRender && askedRender.apply(this, arguments);
    const here = $("#sideUsers");
    if (here && p) {
      const online = p.online || [];
      const named = online.filter((o) => !o.anonymous);
      const me = identity.user ? (named.find((o) => o.user === identity.user) || { user: identity.user, name: identity.display || "you" }) : null;
      const rest = named.filter((o) => !me || o.user !== me.user);
      const anon = online.filter((o) => o.anonymous);
      const one = (o, cls) => `<span class="one ${cls || ""}">${escapeHtml(o.name || o.display || "user")}</span>`;
      const html = (me ? one({ name: identity.display && identity.display !== "you" ? identity.display : me.name }, "me") : "") +
        rest.map((o) => one(o)).join("") +
        (anon.length ? `<button type="button" class="others">${othersOpen ? "Hide others" : "See others (" + anon.length + ")"}</button>` : "") +
        (othersOpen ? anon.map((o) => one({ name: (o.name || "Anonymous") + (o.human >= 0.6 ? "" : " · maybe a robot") }, "anon")).join("") : "");
      if (html !== lastHere) {                                // nothing is redrawn when nothing changed
        lastHere = html; here.innerHTML = html;
        const b = here.querySelector(".others"); if (b) b.onclick = () => { othersOpen = !othersOpen; lastHere = ""; window.renderPresence(p); };
      }
      here.classList.toggle("on", Boolean(html));
    }
    for (const s of document.querySelectorAll('#counts [title="guesses"]')) {
      s.title = "maybe robots"; s.textContent = "\u{1F916} " + (s.textContent.match(/\d+/) || ["0"])[0];
    }
    return out;
  };

  // ---- the first draw and the feed -----------------------------------------------------------------
  // The feed is fetched every few seconds whether the socket works or not: others' messages cannot
  // depend on a socket that a proxy or a sleeping tab has cut. The socket only makes it quicker.
  const askedPresence = window.requestPresence;
  window.requestPresence = function () { refreshFeed(false); return askedPresence && askedPresence.apply(this, arguments); };
  repaintLog(true);
  refreshFeed(true);
  setInterval(() => { paintControls(); refreshFeed(false); if (Date.now() - roomsAt > 30000) refreshRooms(); }, 4000);
  paintControls();
  window.addEventListener("focus", () => refreshFeed(true));
})();
