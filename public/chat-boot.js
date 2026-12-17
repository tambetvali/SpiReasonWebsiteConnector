// Loaded first on /chat. A page in a frame may not keep the sign-in cookie (third-party cookie rules),
// so the session also travels as a token: kept in this browser, offered by the page that holds the
// frame (hash #t=…, or a message), and sent as a header. The cookie still works wherever it is kept.
(function () {
  "use strict";
  var KEY = "laegos.token";
  var framed = window.top !== window;
  var parentSays = function (msg) { if (framed) try { window.parent.postMessage(msg, "*"); } catch (e) { /* none */ } };
  var ok = function (t) { return typeof t === "string" && /^[A-Za-z0-9_\-=]{20,4000}$/.test(t); };
  var read = function () { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
  var write = function (t) { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch (e) { /* private mode */ } };

  var m = /[#&]t=([^&]+)/.exec(location.hash);
  if (m) {
    var fromHash = decodeURIComponent(m[1]);
    if (ok(fromHash)) write(fromHash);
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* none */ }
  }

  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var local = url.charAt(0) === "/" || url.indexOf(location.origin) === 0;
    if (!local || url.indexOf("/api/") < 0) return realFetch(input, init);
    var token = read();
    var opts = Object.assign({}, init || {});
    if (token) { var h = new Headers(opts.headers || (typeof input !== "string" && input.headers) || {}); h.set("x-laegos-session", token); opts.headers = h; }
    var p = realFetch(input, opts);
    if (url.indexOf("/api/whoami/clear") >= 0) { write(""); parentSays({ laegos: "clear" }); }
    else if (url.indexOf("/api/whoami") >= 0) {
      p.then(function (res) { return res.clone().json(); }).then(function (d) {
        if (d && d.token && ok(d.token)) { write(d.token); parentSays({ laegos: "token", token: d.token }); }
        else if (d && d.id === null && read()) { write(""); }        // the server no longer knows this token
      }).catch(function () { /* keep what we have */ });
    }
    return p;
  };

  // A page that holds the frame may also tell it later.
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (!d || d.laegos !== "token" || !ok(d.token)) return;
    write(d.token);
  });
  parentSays({ laegos: "hello" });
})();
