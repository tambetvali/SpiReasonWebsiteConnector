# The "👤💬" button on spireason.neocities.org — what to copy, and where

This page answers every question about the one button in the top bar of
<https://spireason.neocities.org/>: what it does now, what it does after the change, which files to
paste into Neocities, and what to leave alone.

The button is **one self-contained block**: some HTML, a small style, a small script. It does not
depend on the connector's page, on a framework or on a build step. Paste it where the old button is
and the work is done.

---

## 1. Where it goes

Neocities pages are plain HTML files. The button lives in the top bar, which is usually a fixed
`<header>` or a `<div class="topbar">` that every page shares (Neocities' *index.html* plus each page
that repeats it, or a template if you use one).

**Copy this block into the top bar, exactly where the old "👤💬" button was:**

```html
<!-- LaeGOS top bar: the chat button, its dropdown, and the count. Nothing else is needed. -->
<div id="laegos-bar">
  <a id="laegos-chat" href="https://spireasonwebsiteconnector.tambetvali.workers.dev/chat"
     target="_blank" rel="noopener" title="Open the chat">
    <span class="ico">👤💬</span>
    <span id="laegos-count" class="count" hidden></span>
    <span id="laegos-new" class="new" hidden>new</span>
  </a>
  <button id="laegos-more" type="button" aria-haspopup="true" aria-expanded="false"
          title="More">▾</button>
  <div id="laegos-menu" hidden>
    <a href="https://spireasonwebsiteconnector.tambetvali.workers.dev/chat"
       target="_blank" rel="noopener">Chatbox</a>
    <a href="https://spireasonwebsiteconnector.tambetvali.workers.dev/#profile"
       target="_blank" rel="noopener">User tambetvali Profile / Links</a>
    <div class="who3" id="laegos-who3" title="people here who can talk, by interest, trust and verification">
      <span class="one"><span class="n" id="laegos-interest">0</span><span class="w">interest</span></span>
      <span class="one"><span class="n" id="laegos-trust">0</span><span class="w">trust</span></span>
      <span class="one"><span class="n" id="laegos-verified">0</span><span class="w">verified</span></span>
    </div>
  </div>
</div>

<style>
  #laegos-bar { position: relative; display: inline-flex; align-items: center; gap: 2px; }
  #laegos-bar a, #laegos-bar button { text-decoration: none; color: inherit; }
  #laegos-chat { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px;
                 border-radius: 6px; }
  #laegos-chat:hover { background: rgba(255,255,255,.12); }
  #laegos-bar .ico { font-size: 1em; }
  #laegos-bar .count { font-size: .8em; font-weight: 700; }
  #laegos-bar .count.zero { opacity: .5; font-weight: 400; }
  #laegos-bar .new { font-size: .7em; color: #e8837b; font-weight: 700; letter-spacing: .04em; }
  #laegos-more { border: 0; background: none; cursor: pointer; font-size: .9em; padding: 0 4px;
                 line-height: 1; }
  #laegos-menu { position: absolute; top: 100%; right: 0; z-index: 60; min-width: 220px;
                 background: #fff; color: #111; border: 1px solid rgba(0,0,0,.15);
                 border-radius: 8px; box-shadow: 0 8px 22px rgba(0,0,0,.25); padding: 4px; }
  #laegos-menu a { display: block; padding: 6px 9px; border-radius: 6px; font-size: .9em; }
  #laegos-menu a:hover { background: rgba(0,0,0,.06); }
  /* Three counts on one line, the word under each number in small letters. */
  #laegos-who3 { display: flex; gap: 12px; justify-content: space-around; padding: 7px 8px 5px;
                 margin-top: 3px; border-top: 1px solid rgba(0,0,0,.12); }
  #laegos-who3 .one { display: flex; flex-direction: column; align-items: center; line-height: 1.1; }
  #laegos-who3 .n { font-size: 13px; font-weight: 700; }
  #laegos-who3 .w { font-size: 9px; letter-spacing: .02em; opacity: .7; }
  @media (prefers-color-scheme: dark) {
    #laegos-menu { background: #171c26; color: #e9eef7; border-color: rgba(255,255,255,.16); }
    #laegos-menu a:hover { background: rgba(255,255,255,.09); }
    #laegos-who3 { border-top-color: rgba(255,255,255,.16); }
  }
</style>

<script>
/* The same static behaviour as before: the button is a link, not a script. Only the number and the
   word "new" are filled in, and if the network is down they stay empty and nothing else changes. */
(function () {
  var API = "https://spireasonwebsiteconnector.tambetvali.workers.dev";
  var chat = document.getElementById("laegos-chat");
  var count = document.getElementById("laegos-count");
  var fresh = document.getElementById("laegos-new");
  var more = document.getElementById("laegos-more");
  var menu = document.getElementById("laegos-menu");

  /* A tick: ▾ opens the two links, clicking anywhere else closes it. */
  more.addEventListener("click", function (e) {
    e.stopPropagation();
    var open = menu.hidden;
    menu.hidden = !open;
    more.setAttribute("aria-expanded", open ? "true" : "false");
  });
  document.addEventListener("click", function () { menu.hidden = true;
    more.setAttribute("aria-expanded", "false"); });

  /* The numbers. Stored in this browser, and mirrored on the server so clearing the browser is not
     a way to lose what is new. */
  var KEY = "laegos_bar_mark";
  var mark = { lastSeen: 0, lastMine: 0 };
  try { mark = JSON.parse(localStorage.getItem(KEY)) || mark; } catch (e) { /* private mode */ }

  function ask() {
    fetch(API + "/api/chat/since", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ room: "lobby", lastSeen: mark.lastSeen || 0, lastMine: mark.lastMine || 0 })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || typeof d.sinceLastSeen !== "number") return;
      /* The main number: everything after the last message you have not seen. If you have never been
         here, it is the whole room. It is a number, not a badge, so "0" is shown quietly. */
      count.hidden = false;
      count.textContent = String(d.sinceLastSeen);
      count.className = "count" + (d.sinceLastSeen ? "" : " zero");
      /* "new" is the last five minutes, and only while something is unread. */
      fresh.hidden = !(d.sinceLastSeen > 0 && d.sinceFive > 0);
    }).catch(function () { /* offline: no number, no word, and the link still works */ });
  }

  chat.addEventListener("click", function () {
    var now = Date.now();
    mark.lastSeen = now;
    try { localStorage.setItem(KEY, JSON.stringify(mark)); } catch (e) { /* private mode */ }
    fetch(API + "/api/chat/since/mark", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lastSeen: now, lastMine: mark.lastMine || 0 }) }).catch(function () {});
    count.hidden = true; fresh.hidden = true;
  });

  /* The three counts under the two links: people here who can talk, by interest, trust and
     verification. They are the same three numbers the chat shows in its header. */
  function whoIsHere() {
    fetch(API + "/api/chat/profiles", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ room: "lobby" }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (!d) return;
        var set = function (id, n) { var el = document.getElementById(id); if (el) el.textContent = String(n || 0); };
        set("laegos-interest", d.interest);
        set("laegos-trust", d.trust);
        set("laegos-verified", d.verification);
      }).catch(function () { /* offline: the three numbers stay as they were */ });
  }

  ask();
  whoIsHere();
  setInterval(ask, 60000);
  setInterval(whoIsHere, 60000);
})();
</script>
```

Paste it as one piece. The three parts belong together: the `div` gives the elements, the `style`
makes it look like the bar it sits in, and the `script` fills in the numbers.

---

## 2. What the numbers mean

| What you see | What it counts |
| --- | --- |
| the number beside 👤💬 | messages after **the last message you have not seen** — if you have never opened the chat, the whole room |
| the red word **new** | shown only while something is unread **and** it arrived in the **last 5 minutes** |
| both empty | nothing is waiting for you |

The count is deliberately three numbers in one:

- **after your own last message** — "did anybody answer me?";
- **after the last message you looked at** — "what came while I was away?";
- **in the last 10 minutes** — the live part, which the chat itself shows with its "10 min" ring.

The page keeps your mark in the browser *and* sends it to the connector (`/api/chat/since/mark`), so
clearing the browser's storage does not make a month of messages look new. A visitor who has never
signed in has no account to mark; for them the number is the plain count of the room, which is honest
and needs no cookie.

---

## 2a. The three counts under the links

The tick (▾) opens two links and, under them, **three numbers on one line**, each with its word in
small letters underneath:

```
   2        1        0
interest  trust  verified
```

They are people **here right now, signed in, and able to talk** — the same three numbers the chat
shows in its own header. The order is the order the bits mean: trust first, then verification, then
interest. They come from one request:

```
POST https://…workers.dev/api/chat/profiles   {"room": "lobby"}
→ {"room":"lobby","total":3,"interest":2,"trust":1,"verification":0,"people":[…]}
```

An anonymous visitor is never counted in them: nobody can be trusted, verified or found interesting
before they have a name.

## 3. The anchor: jumping to the chat without hiding its top

The chat page has an anchor with an id, and the page itself leaves room for a fixed bar:

- the id is **`chat`** on the chat page (`https://…workers.dev/chat#chat`);
- the chat page's own top area is **sticky**, and the scroll target is padded by `scroll-margin-top`
  so a fixed bar of up to **64 px** never covers it.

To link to the chat from a long page of your own, use:

```html
<a href="https://spireasonwebsiteconnector.tambetvali.workers.dev/chat#chat">the chat</a>
```

If your Neocities page has its own fixed top bar, add this once to that page's style, so an anchor
inside the page lands below the bar:

```css
:target { scroll-margin-top: 64px; }
```

(64 px is the height of the bar in the block above. If your bar is taller, use its height.)

---

## 4. What does not change

- The button is still a **link**: no script is needed to make it work, and the dropdown items are
  links too, opening in a new tab as before.
- The old behaviour is kept exactly: 👤💬 opens the chat, the tick shows the two destinations.
- Nothing is loaded from a third party: one request to the connector, every minute, and nothing else.

---

## 5. Where the code lives

| File | What it holds |
| --- | --- |
| `NEOCITIES.md` (this file) | the block above, and what each part does |
| `public/chat.html` | the chat page, with the `#chat` anchor and the sticky top area |
| `src/index.js` | `/api/chat/since` and `/api/chat/since/mark` |
| `src/chat.js` | the counts: since you looked, since you spoke, ten minutes, five minutes |


---

## Shared login (put this on BOTH Neocities pages: `/` and `/chat/`)

Browsers may refuse the sign-in cookie inside a frame. This block lets the page that holds the frame keep the
login for the frame, so signing in once keeps you signed in on both pages, and **Sign out** signs out on both.
It replaces the old `<iframe>`.

```html
<div id="laegos-chat"></div>
<script>
/* LaeGOS chat in a frame, with one login shared by every page of this site */
(function () {
  var O = "https://spireasonwebsiteconnector.tambetvali.workers.dev", K = "laegos.token";
  var t = ""; try { t = localStorage.getItem(K) || ""; } catch (e) {}
  var f = document.createElement("iframe");
  f.src = O + "/chat" + (t ? "#t=" + encodeURIComponent(t) : "");
  f.title = "Chat"; f.allow = "fullscreen"; f.style.cssText = "width:100%;height:78vh;min-height:460px;border:0";
  document.getElementById("laegos-chat").appendChild(f);
  addEventListener("message", function (e) {
    if (e.origin !== O || !e.data || !e.data.laegos) return;
    try {
      if (e.data.laegos === "token") localStorage.setItem(K, e.data.token);
      if (e.data.laegos === "clear") localStorage.removeItem(K);
    } catch (x) {}
  });
})();
</script>
```

After the first sign-in the frame sends the token up (`postMessage`); the page stores it under `laegos.token` and hands
it back in the frame address the next time. The token is the same session the cookie holds.
