// The interface layer of the chat page. chat.html calls repaintLog() and reads showAll but never
// defined them, so no message was ever drawn; this file defines them, and lays out messages, pictures,
// names and the frame cookie. Loaded by the /chat route after chat.html. Folding it into chat.html is
// planned (docs/CLAUDE-REPORT.md).
(function () {
  "use strict";
  window.showAll = false;

  const style = document.createElement("style");
  style.textContent = `
  .msg .row { display: flex; gap: 10px; align-items: flex-start; }
  .msg .main { flex: 1 1 auto; min-width: 0; }
  .msg img.av { border-radius: 50%; object-fit: cover; flex: 0 0 auto; border: 1px solid var(--line); background: var(--soft); }
  .msg img.av.big { width: 44px; height: 44px; }
  .msg img.av.small { width: 22px; height: 22px; margin-top: 2px; }
  .msg.is-short .said .body { font-size: 1.12em; }
  .msg.is-long .said .body { font-size: 12px; line-height: 1.45; color: var(--ink); }
  .msg.is-long .who { font-size: 12px; }
  .msg .said .body { min-width: 0; overflow-wrap: anywhere; }
  .msg .said .body.folded:not(.open) { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .msg button.more { font-size: 11px; padding: 0 8px; margin-top: 2px; border-radius: 999px; background: transparent; color: var(--accent); border-color: var(--line); }
  .msg .said.long .thumb { max-height: 56px; max-width: 72px; }
  .msg .said.short .thumb { max-height: 168px; max-width: 240px; }
  .msg .body a { color: var(--accent); }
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

  // ---- one message ------------------------------------------------------------------------------
  function avatarHtml(m, big) {
    if (!m.author || hasIcon.get(m.author) === false) return "";
    return `<img class="av ${big ? "big" : "small"}" alt="" loading="lazy" data-author="${escapeHtml(m.author)}" ` +
      `src="/api/icon?id=${encodeURIComponent(m.author)}" />`;
  }

  window.messageNode = function (m) {
    const text = String(m.text || m.body || "");
    const short = text.length <= SHORT_CHARS && (text.match(/\n/g) || []).length < 2;
    const folds = text.length > READ_MORE_CHARS || (text.match(/\n/g) || []).length > 4;
    const el = document.createElement("div");
    el.className = "msg " + (short ? "is-short" : "is-long") + (m.violation ? " violation" : "");
    el.dataset.id = m.id;
    const who = m.display || m.author || "visitor";
    const thumbUrl = `/api/chat/thumb?id=${encodeURIComponent(m.id)}`;
    el.innerHTML =
      `<div class="row">${avatarHtml(m, short)}<div class="main">` +
      `<div class="head"><span class="who">${escapeHtml(who)}</span><span class="when">${when(m.at)}</span>` +
      (m.violation ? ` <span class="flag">violation</span>` : "") +
      (m.boring ? ` <span class="flag">boring</span>` : "") +
      (m.suspicious ? ` <span class="flag">suspicious</span>` : "") +
      ` <span class="votes"><button type="button" class="pos" title="Accept">Accept</button>` +
      `<button type="button" class="report" title="Report">Report</button></span></div>` +
      `<div class="said ${short ? "short" : "long"}">` +
      (m.thumb ? `<a href="${thumbUrl}" target="_blank" rel="noopener"><img class="thumb" loading="lazy" alt="" src="${thumbUrl}" /></a>` : "") +
      `<div class="body${folds ? " folded" : ""}">${renderBody(text)}</div></div>` +
      (folds ? `<button type="button" class="more" aria-expanded="false">read more ▾</button>` : "") +
      `</div></div>`;
    el.querySelector(".pos").onclick = () => vote(m.id, "interesting", 1);
    el.querySelector(".report").onclick = () => vote(m.id, "interesting", -1);
    const av = el.querySelector("img.av");
    if (av) {
      av.onload = () => hasIcon.set(m.author, true);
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

  // ---- the log ----------------------------------------------------------------------------------
  window.repaintLog = function (stick) {
    const log = $("#log");
    if (!log) return;
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    const seen = new Set();
    let list = allMessages.filter((m) => m && m.id && !seen.has(m.id) && seen.add(m.id));
    const bySignificance = $("#sort") && $("#sort").value === "significance";
    if (!bySignificance) list.sort((a, b) => (a.at || 0) - (b.at || 0));
    if (!window.showAll) {
      // A few from each person: their newest three, in the order everyone wrote them.
      const count = new Map();
      const keep = new Set();
      for (let i = list.length - 1; i >= 0; i--) {
        const key = list[i].author || `n:${list[i].display}`;
        const n = (count.get(key) || 0) + 1;
        count.set(key, n);
        if (n <= 3) keep.add(list[i].id);
      }
      list = list.filter((m) => keep.has(m.id));
    }
    // Keep a message that is open, open: repainting must not fold what somebody is reading.
    const open = new Set([...log.querySelectorAll(".msg .body.open")].map((b) => b.closest(".msg").dataset.id));
    log.innerHTML = "";
    if (!list.length) {
      log.innerHTML = `<p class="hint">No messages in this window yet. Say something.</p>`;
      return;
    }
    for (const m of list) {
      const node = messageNode(m);
      if (open.has(String(m.id))) {
        const body = node.querySelector(".body"), more = node.querySelector(".more");
        if (body) body.classList.add("open");
        if (more) more.textContent = "show less ▴";
      }
      log.appendChild(node);
    }
    if (stick || near) log.scrollTop = log.scrollHeight;
  };

  window.addMessage = function (m) {
    if (!m || !m.id || allMessages.some((x) => x.id === m.id)) return;
    allMessages.push({ ...m, at: m.at || m.createdAt || Date.now(), text: m.text || m.body || "" });
    repaintLog(true);
  };

  window.requestHistory = async function () {
    try {
      const res = await fetch("/api/chat/history", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ room: currentRoom(), window: Number($("#window").value || 3600),
          sort: $("#sort").value || "time", filter: $("#filter").value || "none" }),
      });
      const data = await res.json();
      // The room answers with a list; older callers wrapped it in an object.
      const list = Array.isArray(data) ? data : (data.messages || data.history || []);
      allMessages = list.slice();
      repaintLog(true);
    } catch { /* the socket or the next poll will bring them */ }
  };

  window.sendMessage = async function (e) {
    if (e) e.preventDefault();
    const box = $("#body");
    const text = box.value.trim();
    if (!text && !pendingClip) return;
    if (!identity.user) { paintSignedIn(false); return; }
    const note = $("#meNote");
    box.value = "";
    paintSend();
    growBox();
    try {
      const res = await fetch("/api/chat/post", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ room: currentRoom(), text, image: pendingClip, handles: handlesIn(text) }),
      });
      const data = await res.json().catch(() => ({}));
      if (data && data.id) {
        pendingClip = null;
        $("#clipPeek").hidden = true; $("#clipPeek").src = ""; $("#clipClear").hidden = true; $("#clipInput").value = "";
        addMessage({ ...data, display: data.display || identity.display });
        return;
      }
      box.value = text; paintSend(); growBox();                       // refused: the words are not lost
      if (res.status === 401) { await identify(); }
      if (note) note.textContent = data.error || "The message could not be sent.";
      flash(data.error || "The message could not be sent.");
    } catch {
      box.value = text; paintSend(); growBox();
      flash("Your connection dropped before the answer came. Your words are still in the box.");
    }
  };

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
    if (!name && !file) { note.textContent = "Write a name, or choose a picture."; return; }
    if (file && file.size > PICTURE_MAX) {
      note.textContent = `That picture is ${Math.round(file.size / 1024)} KB. 256 KB is the most.`; return;
    }
    note.textContent = "Saving…";
    try {
      if (name) {
        const res = await fetch("/api/name", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, room: currentRoom() }) });
        const data = await say(res);
        if (!res.ok) { note.textContent = data.error || "The name could not be saved."; return; }
        identity.display = name;
        $("#whoami").textContent = name;
      }
      if (file) {
        const res = await fetch("/api/icon/save", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ bytes: await readBase64(file), mime: file.type }) });
        const data = await say(res);
        if (!res.ok) { note.textContent = data.error || "The picture could not be saved."; return; }
        identity.iconAt = Date.now();
        hasIcon.delete(identity.user);
        $("#myIcon").value = "";
      }
      paintMe();
      note.textContent = "Saved.";
      requestPresence();
      requestHistory();
    } catch { note.textContent = "Your connection dropped before the answer came. Try again."; }
  }, true);

  // Choosing a picture saves it: no second press.
  $("#myIcon").addEventListener("change", () => { if ($("#myIcon").files[0]) $("#meRow").requestSubmit(); });

  // ---- inside a frame (spireason.neocities.org) ---------------------------------------------------
  // A browser may keep the frame's cookie away from it. The page says so and offers the two ways out:
  // allow it for this frame, or open the chat in its own window.
  async function frameCookies() {
    if (window.top === window) return;
    const panel = $("#signin");
    if (!panel || $("#frameNote")) return;
    const note = document.createElement("p");
    note.className = "hint"; note.id = "frameNote";
    note.innerHTML = 'This chat sits inside another page. If signing in does not stick: ' +
      '<a href="#" id="allowCookies">allow it for this frame</a> or <a href="/chat" target="_blank" rel="noopener">open the chat in its own window</a>.';
    panel.appendChild(note);
    $("#allowCookies").onclick = async (e) => {
      e.preventDefault();
      try {
        if (document.requestStorageAccess) await document.requestStorageAccess();
        await identify();
        connect();
        requestHistory();
      } catch { flash("The browser refused. Open the chat in its own window."); }
    };
    try {
      // Already allowed before (a granted permission): take it without asking.
      if (document.hasStorageAccess && !(await document.hasStorageAccess()) && document.requestStorageAccess) {
        await document.requestStorageAccess().then(() => { identify().then(() => { connect(); requestHistory(); }); }).catch(() => {});
      }
    } catch { /* the link above remains */ }
  }
  frameCookies();

  // ---- the first draw and a quiet poll -----------------------------------------------------------
  // The socket brings messages; this brings them too when it cannot (a proxy, a sleeping tab).
  requestHistory();
  setInterval(() => { if (!ws || ws.readyState !== 1) requestHistory(); }, 8000);
  window.addEventListener("focus", () => { requestPresence(); if (!ws || ws.readyState !== 1) requestHistory(); });
})();
