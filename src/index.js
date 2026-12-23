// One entry point: webpage, iframe chat, two MCP surfaces, OAuth, one WebSocket.
// It runs on Cloudflare Workers (Durable Objects) and on Node (Render) through `run.js`,
// because it only ever asks `env.REGISTRY`, `env.CHAT` and `env.SPAM` for a `fetch`.
import { Registry } from "./registry.js";
import { ChatRoom } from "./chat.js";
import { parseAudience, audienceOf } from "./audience.js";
import { OFFICIAL, RESERVED, isReserved, normalizeRoom, validRoomName } from "./rooms.js";
import { SpamGate } from "./spam.js";
import { handleMcp, pluginPage } from "./mcp.js";

// Common-word names for the two surfaces: the page shows "View" and "Edit", the address says
// which plugin it is.
const PLUGIN_ALIASES = {
  "/ChatViewPlug": "view", "/ChatViewPlug/": "view", "/chatviewplug": "view",
  "/ChatEditPlug": "edit", "/ChatEditPlug/": "edit", "/chateditplug": "edit",
};
import { startAuth, finishAuth, providerList, sessionOf, configReport, emailLoginOn } from "./auth.js";
import { signIn, linkLogin, setPassword } from "./mail.js";
import { ROOM_KINDS, roomId, canReadRoom, canWriteRoom, canCreateRoom } from "./store.js";
import { extractLinks } from "./links.js";
import { ownView, ecosystemBrief } from "./ecosystem.js";
import { scanLink, linkId } from "./scanner.js";
import { searchRecords, progress, summarizeBatch, indexRecord, archiveChunks } from "./catalog.js";

export { Registry, ChatRoom, SpamGate };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}

function registry(env) {
  return env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
}
// Who may do what: the owner is the first e-mail in POWER_USERS (or the house owner); the rest of
// that list are power users; administrators and later power users are kept by the room.
async function roleOf(env, session) {
  if (!session) return "visitor";
  const email = String(session.email || session.id || "").toLowerCase();
  const list = String(env.POWER_USERS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (email === "tambetvali@proton.me" || (list[0] && email === list[0])) return "owner";
  if (list.includes(email)) return "power";
  const out = await chatApi(env, "/role/of", { id: session.id }).catch(() => ({}));
  return (out && out[session.id]) || "user";
}

// What each author is called now: a name or username changed later changes every message of theirs.
const nameCache = new Map();
async function liveNames(env, ids) {
  const now = Date.now(), out = {};
  await Promise.all([...new Set(ids)].filter(Boolean).slice(0, 60).map(async (id) => {
    const hit = nameCache.get(id);
    if (hit && now - hit.t < 20000) { out[id] = hit.v; return; }
    const u = await reg(env, "/user", { id }).catch(() => null);
    const v = u && !u.error ? { display: shownName(u, id), handle: u.handle || "" } : null;
    nameCache.set(id, { t: now, v });
    out[id] = v;
  }));
  return out;
}

function chat(env) {
  return env.CHAT.get(env.CHAT.idFromName("lobby"));
}
function publicOrigin(request, env) {
  const fixed = env.PUBLIC_ORIGIN;
  if (fixed) return String(fixed).replace(/\/$/, "");
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

function openapiDocument(origin) {
  const jsonBody = (schema) => ({ "application/json": { schema } });
  return {
    openapi: "3.1.0",
    info: { title: "LaeGOS Connector", version: "1.0.0",
      description: "Read the catalog, links and rooms; write with a session." },
    servers: [{ url: origin }],
    paths: {
      "/api/catalog": { get: { operationId: "listUsers", summary: "Visible users with their six-bit status",
        parameters: [
          { name: "axis", in: "query", schema: { type: "string", enum: ["strength", "trust", "verified", "interesting"] } },
          { name: "direction", in: "query", schema: { type: "string", enum: ["asc", "desc"] } },
        ],
        responses: { 200: { description: "Users", content: jsonBody({ type: "object" }) } } } },
      "/api/links": { get: { operationId: "listLinks", summary: "Registered links with summaries and thumbnails",
        responses: { 200: { description: "Links", content: jsonBody({ type: "object" }) } } } },
      "/api/rooms": { get: { operationId: "listRooms", summary: "Public rooms, channels and private chats",
        responses: { 200: { description: "Rooms", content: jsonBody({ type: "array", items: { type: "object" } }) } } } },
      "/api/messages": { get: { operationId: "readMessages", summary: "Messages of one room",
        parameters: [{ name: "room", in: "query", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "Messages", content: jsonBody({ type: "array", items: { type: "object" } }) } } } },
      "/api/post": { post: { operationId: "postMessage", summary: "Post a message (needs a session)",
        requestBody: { content: jsonBody({ type: "object", required: ["room", "body"],
          properties: { room: { type: "string" }, body: { type: "string" } } }) },
        responses: { 200: { description: "Saved message", content: jsonBody({ type: "object" }) } } } },
      "/api/profile": { post: { operationId: "setProfile", summary: "Change your own profile (needs a session)",
        responses: { 200: { description: "The saved profile", content: jsonBody({ type: "object" }) } } } },
      "/api/plugin/manifest": { get: { operationId: "getManifest", summary: "What this connector offers",
        responses: { 200: { description: "Manifest", content: jsonBody({ type: "object" }) } } } },
    },
    components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: "laegos_session" } } },
  };
}

// A call to a Durable Object. The object is handed a plain request: a route name, and a `json()`
// that answers the body. Both hosts understand that shape, and neither has to build a Request.
function rpc(url, body) {
  // A real Request: a stub's fetch() rejects a look-alike object, which is what made every name,
  // picture, post, history and presence call fail. The Node stand-in accepts a Request too.
  return new Request(url, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}) });
}

// The gate takes the same shape, for the same reason.
function gateRequest(path, body) {
  return new Request(`https://gate${path}`, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
}

// A handle is unique; the registry refuses a duplicate, so a taken one gets a number.
async function claimHandle(env, id, wanted, force) {
  const user = await reg(env, "/user", { id }).catch(() => null);
  if (user && user.handle && !force) return user.handle;
  const base = String(wanted || String(id).split("@")[0] || "user").toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "user";
  if (isReserved(base)) return (user && user.handle) || `${base}-user`;
  for (let n = 1; n < 50; n++) {
    const handle = n === 1 ? base : `${base}${n}`;
    const out = await reg(env, "/upsert", { id, handle }).catch(() => null);
    if (out && out.handle === handle) return handle;
  }
  return (user && user.handle) || base;
}
// Who may open the room "name", and whose it is. A free name belongs to nobody; a username (alone or in front of a
// slash) belongs to that user, whose estate others may enter but not open; reserved names are official or closed.
async function roomPlan(env, session, nameRaw) {
  const name = normalizeRoom(nameRaw);
  if (OFFICIAL[name]) return { name };
  if (!validRoomName(name)) return { error: "Room names are 2 to 32 letters, digits or dashes; your own rooms are username/name." };
  const role = await roleOf(env, session);
  const mod = role === "admin" || role === "owner";
  const [prefix, rest] = name.includes("/") ? name.split("/") : [null, name];
  const mine = await handleOf(env, session);
  const byHandle = async (h) => { const u = await reg(env, "/byhandle", { handle: h }).catch(() => null); return u && u.id ? u : null; };
  if (prefix) {
    if (prefix === "metacosmos") return { name };                                  // a room of its own under metacosmos
    if (isReserved(prefix)) return mod ? { name, ownerId: session.id, owner: prefix } : { error: "That estate is reserved." };
    if (prefix === mine) return { name, ownerId: session.id, owner: prefix };
    const u = await byHandle(prefix);
    if (u) return { name, ownerId: u.id, owner: prefix, onlyOwner: true };         // somebody else's estate: enter, not open
    return { error: "No user is called that: a name in front of a slash belongs to that user." };
  }
  if (isReserved(rest)) return { error: "That name is reserved." };
  if (rest === mine) return { name, ownerId: session.id, owner: rest };
  const u = await byHandle(rest);
  if (u) return { name, ownerId: u.id, owner: rest, onlyOwner: true };
  return { name };                                                                  // a free name
}
async function handleOf(env, session) {
  if (!session) return "";
  const user = await reg(env, "/user", { id: session.id }).catch(() => null);
  return (user && user.handle) || String(session.id).split("@")[0].toLowerCase();
}

// The name people see: what they chose, else the part of the address before the @, never the address.
function shownName(user, id) {
  const chosen = user && user.display && user.display !== "Anonymous" ? user.display : "";
  return chosen || (user && user.handle) || String(id || "").split("@")[0] || "user";
}

function fromBase64(text) {
  try {
    const bin = atob(String(text).replace(/\s+/g, ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}
async function pictureResponse(res, maxAge) {
  if (!res || !res.ok) return new Response("", { status: 404 });
  const raw = new Uint8Array(await res.arrayBuffer());
  const mime = res.headers.get("content-type") || "image/png";
  const [a, b, c, d] = raw;
  const realBytes = a === 0x89 || a === 0xff || a === 0x47 || (a === 0x52 && b === 0x49);
  const bytes = realBytes ? raw : (fromBase64(new TextDecoder().decode(raw)) || raw);
  return new Response(bytes, { status: 200,
    headers: { "content-type": mime, "cache-control": `private, max-age=${maxAge}` } });
}

async function reg(env, path, body) {
  // A route name rather than a URL, so a Node store can answer it without parsing a URL.
  const res = await registry(env).fetch(rpc(`https://registry${path}`, body));
  return res.json();
}
// The raw answer, for a route that returns bytes (a picture) rather than JSON.
async function chatApiRaw(env, path, body) {
  return chat(env).fetch(rpc(`https://chat${path}`, body));
}

async function chatApi(env, path, body) {
  // A route name, as with the registry: both hosts answer it without parsing a URL.
  const res = await chat(env).fetch(rpc(`https://chat${path}`, body));
  return res.json();
}

// Default rooms: the lobby everyone lands in, one channel per subject, and the bot's own.
const DEFAULT_ROOMS = [
  { id: "lobby", kind: "public", name: "Lobby", topic: "Everything, in one place.", owner: null, locked: 0 },
  { id: "c-laegna", kind: "channel", name: "Laegna", topic: "The book, the reading, the reasoning.", owner: "laegna-spireason-bot", locked: 0 },
  { id: "c-links", kind: "channel", name: "Links", topic: "What we read today.", owner: "laegna-spireason-bot", locked: 0 },
  { id: "c-help", kind: "channel", name: "Help", topic: "Connecting, signing in, using the connector.", owner: "laegna-spireason-bot", locked: 0 },
];

async function roomsOf(env) {
  const stored = await reg(env, "/rooms", {});
  if (Array.isArray(stored) && stored.length) return stored;
  await reg(env, "/rooms/save", { rooms: DEFAULT_ROOMS });
  return DEFAULT_ROOMS;
}

// Fast registration: the link is known the moment it is seen. Its page is read later, by the
// slow pass, so a slow site never holds up the list.
async function addLink(env, { url, owner, collection = "default", visibility = "public", scan = false }) {
  const links = await reg(env, "/links", {});
  const id = linkId(url);
  if (links[id]) return links[id];
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* not a URL */ }
  const record = {
    id, url, host, kind: "web", owner, collection, visibility,
    title: url, docstring: "", summary: "", text: "", thumbnail: "", index: [],
    state: "pending", fetched_at: 0, registered_at: Date.now(),
  };
  if (scan) Object.assign(record, await scanLink(url, { owner, collection, visibility }), { state: "ready" });
  record.index = indexRecord(record);
  links[record.id] = record;
  await reg(env, "/links/save", { links });
  return record;
}

const app = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // spireason.neocities.org/chat, or any page that puts the chat on its own path: the chat is
      // what those addresses mean, so they get the chat rather than a 404.
      if (path === "/chat" || path === "/chat/" || path === "/chat.html") {
        const asset = await env.ASSETS.fetch(new URL("/chat.html", url));
        if (asset && asset.ok) {
          // The interface layer (message layout, pictures, frame cookies) rides on the page.
          // chat.html carries its own script tags (Cloudflare serves it before this route runs);
          // this only adds them for a host that serves the bare page.
          let html = await asset.text();
          if (!html.includes("chat-boot.js")) html = html.replace(/<head[^>]*>/i, (h) => h + '<script src="/chat-boot.js?v=1"></script>');
          if (!html.includes("chat-ui.js")) html = html.replace("</body>", '<script src="/chat-ui.js?v=5"></script></body>');
          return new Response(html, { status: 200, headers: {
            "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
        }
      }

      if (path === "/ws") {
        const room = url.searchParams.get("room") || "lobby";
        const forward = new URL(`https://chat/ws?room=${encodeURIComponent(room)}`);
        for (const [k, v] of url.searchParams) forward.searchParams.set(k, v);
        return chat(env).fetch(forward, request);
      }

      // A plugin is a name, not only a surface: ChatViewPlug and ChatEditPlug, each with its own
      // address, so a link opens that plugin rather than whatever a prefix match reaches first.
      const pluginName = path.replace(/\/$/, "");
      if (PLUGIN_ALIASES[pluginName]) {
        return request.method === "GET" ? pluginPage(PLUGIN_ALIASES[pluginName], request) : json({ error: "POST to the MCP endpoint" }, 405);
      }
      if (path.startsWith("/mcp/")) {
        const mode = path.slice(5).replace(/\/$/, "");
        if (mode !== "view" && mode !== "edit") return json({ error: "use /mcp/view or /mcp/edit" }, 404);
        return handleMcp(request, env, mode);
      }

      // The link in the letter: one use, half an hour, straight in.
      if (path === "/auth/link") return linkLogin(request, env);

      if (path.startsWith("/auth/")) {
        const parts = path.split("/").filter(Boolean); // auth, key, [callback]
        // The key the site uses, and the name people know it by: X is "twitter" inside, "x" in an
        // address. Both work, so a link copied from either place signs in.
        const key = parts[1] === "x" ? "twitter" : parts[1];
        if (parts[2] === "callback") return finishAuth(request, env, key);
        return startAuth(request, env, key);
      }

      if (path.startsWith("/api/")) {
        const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
        const session = sessionOf(request);
        const me = session?.id || body.viewer || null;
        switch (path) {
          case "/api/health": return json({ ok: true, at: Date.now(), faces: ["/", "/chat", "/mcp/view", "/mcp/edit"] });
          case "/api/providers": return json(providerList(env));
          // What the login system is right now: two switches, and for each way in, whether it is on.
          case "/api/config": {
            const config = configReport(env);
            const hf = Boolean(env.HF_TOKEN);
            const openai = Boolean(env.OPENAI_API_KEY);
            return json({
              ...config,
              // Moderation is off until one of the two is given a key. The engine named here is the one
              // that will be used: Hugging Face if it has a token, else OpenAI, else nothing.
              moderation: { on: hf || openai, engine: hf ? "huggingface" : openai ? "openai" : null,
                models: { huggingface: env.HF_MODERATION_MODEL || "unitary/toxic-bert",
                          openai: "omni-moderation-latest" } },
              // The data store is the hosting server's own, and it says which: the Durable Objects on
              // Cloudflare, or a file, a Postgres or Mongo on a Node host. Nothing is required.
              store: String(env.STORE || (env.REGISTRY ? "durable-objects"
                : env.DATABASE_URL ? "postgres" : env.MONGODB_URI ? "mongodb" : "json")),
            });
          }
          // Sign-in: one address, one password box, one letter. No provider involved.
          case "/api/signin": {
            if (!emailLoginOn(env)) return json({ ok: false, sent: false,
              error: "Signing in by e-mail is switched off on this site." }, 403);
            return signIn(request, env, body);
          }
          case "/api/password/set": return setPassword(request, env, body, session);
          // The old names answer the same way, so a page left open in a browser still works.
          case "/api/email/start":
          case "/api/password/login": return emailLoginOn(env) ? signIn(request, env, body)
            : json({ ok: false, error: "Signing in by e-mail is switched off on this site." }, 403);
          case "/api/password/start": return signIn(request, env, body);
          // The chat, over plain HTTP: the page uses these so a message never depends on the socket.
          // The three profile counts on their own: who is here, signed in and able to talk, by
          // interest, trust and verification. The Neocities button shows the same three numbers.
          case "/api/chat/profiles": return json(await chatApi(env, "/profiles", { room: normalizeRoom(body.room) }));
          case "/api/chat/presence": {
            const who = me || body.viewer || null;
            const shown = body.show !== false;
            if (who && shown) {
              // Asking who is here is itself proof of being here: a signed-in visitor shows up at once.
              const user = await reg(env, "/user", { id: who });
              const name = shownName(user, who);
              await chatApi(env, "/name", { id: who, name, room: normalizeRoom(body.room) });
            }
            // The bits and the "may speak" flag go with the question, so the room can count by them.
            const profile = who ? await reg(env, "/user", { id: who }).catch(() => null) : null;
            return json(await chatApi(env, "/presence", { room: normalizeRoom(body.room), viewer: who,
              bits: profile ? Number(profile.bits || 0) : null,
              chatEnabled: profile ? profile.chatEnabled !== false : null }));
          }
          case "/api/chat/history": return json(await chatApi(env, "/history", {
            room: normalizeRoom(body.room), window: body.window || 3600,
            // Two choices, not four: the order, and how much doubt to leave out.
            sort: body.sort === "significance" ? "significance" : "time",
            filter: ["none", "flags", "violation"].includes(body.filter) ? body.filter : "none",
          }));
          case "/api/chat/post/anonymous": {
            // No account, so no one to ban: the gate judges the text twice before it is published.
            return json(await chatApi(env, "/post/anonymous", {
              room: normalizeRoom(body.room), text: body.text, name: body.name,
            }));
          }
          case "/api/purge": {
            // Destroy my history: the messages, the presence, the picture, the votes I cast.
            if (!session) return json(await chatApi(env, "/purge", { name: body.name }), 200);
            const out = await chatApi(env, "/purge", { who: session.id });
            await reg(env, "/purge", { id: session.id });
            return json(out);
          }
          // A message with an optional picture and its @mentions. The page sends the handles it
          // recognized; the room keeps the notification.
          case "/api/chat/post": {
            // No session, no message: a name in the body is not a name anybody proved.
            if (!session) return json({ error: "sign in to write here" }, 401);
            const handles = Array.isArray(body.handles) ? body.handles.slice(0, 8) : [];
            // Directives (@name&whisper, @name&avoid) are read here and enforced by the room.
            const parsed = parseAudience(String(body.text || ""));
            const text = parsed.text.trim();
            for (const h of parsed.to) if (!handles.includes(h)) handles.push(h);
            if (!text && !body.image) return json({ error: "empty message" }, 400);
            const kick = await reg(env, "/kick", { id: session.id }).catch(() => null);
            if (kick && kick.kicked) return json({ error: "a fresh enforced violation blocks posting" }, 403);
            // The gate judges the words on this path too; a gate that is down does not stop a message.
            let verdict = {};
            if (text && env.SPAM) {
              try { verdict = await (await env.SPAM.get(env.SPAM.idFromName("gate"))
                .fetch(gateRequest("/check", { text, author: session.id }))).json(); } catch { verdict = {}; }
            }
            if (verdict && verdict.blocked) return json({ error: "That message was flagged and not posted." }, 422);
            const user = await reg(env, "/user", { id: session.id }).catch(() => null);
            const out = await chatApi(env, "/post", { room: normalizeRoom(body.room), text, author: session.id,
              display: shownName(user, session.id), image: body.image || null, handles,
              flags: (verdict && verdict.bit) || 0, audience: audienceOf(parsed),
              ambition: Array.isArray(body.ambition) ? body.ambition.slice(0, 6) : [] });
            return json(out, out && out.error ? 400 : 200);
          }
          case "/api/chat/thumb": {
            const id = body.id || url.searchParams.get("id") || "";
            return pictureResponse(await chatApiRaw(env, "/thumb", { id, viewer: session ? session.id : null,
              viewerHandle: session ? await handleOf(env, session) : "" }), 86400);
          }
          // The numbers a "👤💬" button shows: new since you last looked, and since you last spoke.
          // No cookie needed: a page that has never signed in gets the plain total, and says so.
          case "/api/chat/since": {
            return json(await chatApi(env, "/since", { room: normalizeRoom(body.room),
              viewer: session ? session.id : "", lastSeen: body.lastSeen || 0, lastMine: body.lastMine || 0 }));
          }
          case "/api/chat/since/mark": {
            return json(await chatApi(env, "/since/mark", { viewer: session ? session.id : (body.viewer || "guest"),
              lastSeen: body.lastSeen || Date.now(), lastMine: body.lastMine || 0 }));
          }
          case "/api/mentions": {
            if (!session) return json({ unread: 0, items: [] });
            return json(await chatApi(env, "/mentions", { handle: body.handle || await handleOf(env, session) }));
          }
          case "/api/mentions/seen": {
            if (!session) return json({ ok: false });
            return json(await chatApi(env, "/mentions/seen", { handle: body.handle || await handleOf(env, session) }));
          }
          case "/api/handle": {
            if (!session) return json({ handle: null });
            return json({ ok: true, handle: await claimHandle(env, session.id, body.wanted || session.id, false) });
          }
          case "/api/chat/feed": {
            const role = await roleOf(env, session);
            const f = await chatApi(env, "/feed", { room: normalizeRoom(body.room), window: body.window || 2592000,
              viewer: session ? session.id : null, viewerHandle: session ? await handleOf(env, session) : "", viewerRole: role });
            if (f && Array.isArray(f.recent)) {
              const names = await liveNames(env, f.recent.map((m) => m.author));
              for (const m of [...f.recent, ...f.priority]) {
                const n = m.author && names[m.author];
                if (n) { m.display = n.display; m.handle = n.handle; }
              }
            }
            return json(f);
          }
          case "/api/username": {
            if (!session) return json({ error: "sign in first" }, 401);
            const want = String(body.handle || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
            if (isReserved(want) && (await roleOf(env, session)) !== "owner") return json({ error: "That username is reserved." }, 403);
            if (want.length < 2) return json({ error: "A username is 2 to 24 letters, digits or dashes." }, 400);
            const out = await reg(env, "/upsert", { id: session.id, handle: want }).catch(() => null);
            if (!out || out.error || out.handle !== want) return json({ error: "That username is taken." }, 409);
            nameCache.delete(session.id);
            return json({ ok: true, handle: want });
          }
          case "/api/rooms": return json(await chatApi(env, "/room/list", {}));
          case "/api/room/create": {
            if (!session) return json({ error: "sign in first" }, 401);
            const plan = await roomPlan(env, session, body.name);
            if (plan.error) return json({ error: plan.error }, 403);
            const res = await chatApiRaw(env, "/room/create", { ...plan, topic: body.topic, userId: session.id });
            return json(await res.json().catch(() => ({ error: "not created" })), res.status);
          }
          case "/api/room/topic":
          case "/api/room/delete": {
            if (!session) return json({ error: "sign in first" }, 401);
            const role = await roleOf(env, session);
            const res = await chatApiRaw(env, path === "/api/room/topic" ? "/room/topic" : "/room/delete",
              { name: body.name, topic: body.topic, userId: session.id, canModerate: role === "admin" || role === "owner" });
            return json(await res.json().catch(() => ({ error: "not done" })), res.status);
          }
          case "/api/chat/pick": {
            if (!session) return json({ error: "sign in first" }, 401);
            const out = await chatApi(env, "/pick", { voter: session.id, target: body.target, on: body.on !== false });
            return json(out, out && out.error ? 400 : 200);
          }
          case "/api/chat/axis": {
            if (!session) return json({ error: "sign in first" }, 401);
            const role = await roleOf(env, session);
            const user = await reg(env, "/user", { id: session.id }).catch(() => null);
            return json(await chatApi(env, "/axis", { target: body.target, axis: body.axis, on: body.on !== false,
              voter: session.id, role: role === "visitor" ? "user" : role, voterBits: Number((user && user.bits) || 0) }));
          }
          case "/api/role/set": {
            if (!session) return json({ error: "sign in first" }, 401);
            const callerRole = await roleOf(env, session);
            const res = await chatApiRaw(env, "/role/set", { target: body.target, role: body.role, callerRole, by: session.id });
            return json(await res.json().catch(() => ({ error: "not set" })), res.status);
          }
          case "/api/metabot/vote": {
            // The bot that stands for the censoring models: a key in the environment, never in the page.
            if (!env.METABOT_KEY || request.headers.get("x-metabot-key") !== env.METABOT_KEY) return json({ error: "not allowed" }, 403);
            return json(await chatApi(env, "/axis", { target: body.target, axis: body.axis, on: body.on !== false,
              voter: "metabot", role: "metabot", voterBits: 0 }));
          }
          case "/api/chat/vote": {
            if (!me) return json({ error: "sign in first" }, 401);
            return json(await chatApi(env, "/vote", { ...body, voter: me }));
          }
          case "/api/whoami/clear": {
            return new Response(JSON.stringify({ ok: true, id: null, anonymous: true }),
              { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store",
                "set-cookie": "laegos_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None" } });
          }
          case "/api/me": return json(session ? await reg(env, "/user", { id: session.id }) : { error: "anonymous" });
          case "/api/own-view": {
            // The one control a user cannot switch off: an enforced violation.
            const user = me ? await reg(env, "/user", { id: me }) : null;
            return json(ownView(user));
          }
          case "/api/ecosystem": return json(ecosystemBrief());
          // ---- plugin downloaders: a manifest an AI can read, an OpenAPI for the API-style
          // providers, and the MCP endpoint itself for the ones that speak MCP.
          case "/api/plugin/manifest": {
            const origin = publicOrigin(request, env);
            return json({
              name: "LaeGOS Connector",
              version: "1.0.0",
              description: "Catalog, link books and live chat for Laegna and SpiReason, with a six-bit I Ching status.",
              homepage: origin,
              logo: `${origin}/img/laegna.png`,
              icon: `${origin}/img/laegna-small.png`,
              auth: { type: "oauth2", providers: providerList(env).map((p) => p.key) },
              mcp: {
                view: { url: `${origin}/mcp/view`, auth: "none", tools: ["get_main_links", "ecosystem_brief", "list_links", "get_link", "list_users", "get_user", "list_rooms", "read_messages", "presence"] },
                edit: { url: `${origin}/mcp/edit`, auth: "bearer", tools: ["set_status", "set_bits", "report", "hide_flags", "set_visibility", "post_message"] },
              },
              openapi: `${origin}/api/plugin/openapi.json`,
              embedding: { iframe: `<iframe src="${origin}/embed" width="100%" height="640" style="border:1px solid #4a3a1e;border-radius:12px" title="LaeGOS Connector"></iframe>` },
            });
          }
          case "/api/plugin/openapi.json": {
            const origin = publicOrigin(request, env);
            return json(openapiDocument(origin));
          }
          case "/api/catalog": return json(await reg(env, "/list", { viewer: me, ...body }));
          case "/api/user": return json(await reg(env, "/user", body));
          // A user switches their own verification off, or puts every control back to its default.
          case "/api/self-verification": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/self-verification", { id: session.id, off: Boolean(body.off), reset: Boolean(body.reset) }));
          }
          case "/api/defaults": {
            if (!session) return json({ error: "sign in first" }, 401);
            await reg(env, "/self-verification", { id: session.id, reset: true });
            await reg(env, "/visibility", { id: session.id, visible: true, presenceVisible: true, chatEnabled: true });
            for (const axis of ["trust", "verified", "interesting"]) {
              await reg(env, "/visibility", { id: session.id, axis, shown: true });
            }
            await reg(env, "/hide-flags", { id: session.id, kinds: [] });
            return json(await reg(env, "/user", { id: session.id }));
          }
          // The passport answers who this is; the user record is created or adopted on first visit,
          // so the same e-mail through any provider is the same person with the same bits.
          case "/api/whoami": {
            if (!session) return json({ id: null, anonymous: true, providers: providerList(env) });
            // The session as a token too: a frame that is refused the cookie can carry it as a header.
            const token = ((request.headers.get("cookie") || "").match(/laegos_session=([^;]+)/) || [])[1] || "";
            // The page shows the composer from the cookie at once and asks this only for the name.
            // So the store gets one second and no more: a slow store must not leave the page waiting.
            let profile = await Promise.race([
              // No display here: a name the person chose is never overwritten by the provider's.
              reg(env, "/upsert", { id: session.id, email: session.email || "", display: "",
                provider: session.provider, providerId: session.id }).catch(() => null),
              new Promise((r) => setTimeout(() => r(null), 2500)),
            ]);
            // A slow start is not a missing profile: ask once more, plainly, before giving up on the name.
            if (!profile || profile.error) {
              profile = await Promise.race([reg(env, "/user", { id: session.id }).catch(() => null),
                new Promise((r) => setTimeout(() => r(null), 4000))]);
            }
            if (!profile || profile.error) {
              return json({ id: session.id, email: session.email || "", display: session.name || "",
                name: session.name || "", providers: providerList(env), bits: 0, token,
                warning: "the profile could not be read just now" });
            }
            // The registry holds the name; "Anonymous" is its empty word, and the page says "you".
            const chosen = profile.display && profile.display !== "Anonymous" ? profile.display : "";
            const handle = profile.handle || await claimHandle(env, session.id, session.id, false).catch(() => "");
            return json({ ...profile, handle, display: chosen || session.name || "", providers: providerList(env), token });
          }
          case "/api/profile": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/upsert", { ...body, id: session.id }));
          }
          case "/api/visibility": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/visibility", { ...body, id: session.id }));
          }
          case "/api/bot-verification": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/visibility", { id: session.id, botVerified: !!body.on }));
          }
          case "/api/contact": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/contact", { ...body, id: session.id }));
          }
          case "/api/vote": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/vote", { ...body, voter: session.id }));
          }
          case "/api/ban": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/ban", { ...body, id: session.id }));
          }
          case "/api/books": return json(await reg(env, "/book/list", {}));
          case "/api/book": return json(await reg(env, "/book/get", body));
          case "/api/book/save": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/book/save", { book: { ...body.book, owner: session.id } }));
          }

          // ---- rooms: public, private, channels and topics inside them
          case "/api/rooms": {
            const rooms = await roomsOf(env);
            const visible = rooms.filter((r) => canReadRoom(r, me));
            return json(visible);
          }
          case "/api/room/create": {
            if (!session) return json({ error: "sign in first" }, 401);
            const kind = ROOM_KINDS.includes(body.kind) ? body.kind : "channel";
            const user = await reg(env, "/user", { id: session.id });
            if (!canCreateRoom(user, kind)) return json({ error: `you cannot create a ${kind}` }, 403);
            const id = roomId(kind, body.slug || body.name, body.parent || "c-general");
            if (!id) return json({ error: "a name is required" }, 400);
            const rooms = await roomsOf(env);
            if (rooms.some((r) => r.id === id)) return json({ error: "that room already exists" }, 409);
            const room = {
              id, kind, name: String(body.name || body.slug || id).slice(0, 60),
              topic: String(body.topic || "").slice(0, 300),
              owner: session.id, parent: body.parent || null, locked: 0,
              members: kind === "private" ? [session.id] : [], created_at: Date.now(),
            };
            rooms.push(room);
            await reg(env, "/rooms/save", { rooms });
            return json(room);
          }
          case "/api/room/topic": {
            if (!session) return json({ error: "sign in first" }, 401);
            const rooms = await roomsOf(env);
            const room = rooms.find((r) => r.id === body.room);
            if (!room) return json({ error: "no such room" }, 404);
            if (room.owner !== session.id && session.id !== "laegna-spireason-bot") {
              return json({ error: "only the room's owner can set its topic" }, 403);
            }
            room.topic = String(body.topic || "").slice(0, 300);
            await reg(env, "/rooms/save", { rooms });
            return json(room);
          }
          case "/api/room/lock": {
            if (!session) return json({ error: "sign in first" }, 401);
            const rooms = await roomsOf(env);
            const room = rooms.find((r) => r.id === body.room);
            if (!room) return json({ error: "no such room" }, 404);
            if (room.owner !== session.id) return json({ error: "only the owner can lock a room" }, 403);
            room.locked = body.locked ? 1 : 0;
            await reg(env, "/rooms/save", { rooms });
            return json(room);
          }
          case "/api/room/can": {
            const rooms = await roomsOf(env);
            const room = rooms.find((r) => r.id === body.room);
            const user = me ? await reg(env, "/user", { id: me }) : null;
            return json({ read: canReadRoom(room, me), write: canWriteRoom(room, user) });
          }

          case "/api/messages": return json(await chatApi(env, "/history", body));
          // Posting without a socket: a serverless function cannot hold one, so the page
          // sends here and the next read picks the message up.
          // A visitor's own name and small picture. Both are trivial: one field, one file.
          case "/api/handle/save": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json({ ok: true, handle: await claimHandle(env, session.id, body.handle || "", true) });
          }
          case "/api/name": {
            if (!session) return json({ error: "sign in first" }, 401);
            const name = String(body.name || "").trim().slice(0, 32);
            if (!name) return json({ error: "a name is needed" }, 400);
            // The registry keeps the name; the room is told so the strip shows it at once.
            nameCache.delete(session.id);
            const saved = await reg(env, "/upsert", { id: session.id, display: name });
            if (!saved || saved.error) return json({ error: "The name could not be saved." }, 502);
            await chatApi(env, "/name", { id: session.id, room: normalizeRoom(body.room), name }).catch(() => null);
            return json({ ok: true, name });
          }
          case "/api/icon/save": {
            if (!session) return json({ error: "sign in first" }, 401);
            const saved = await chatApiRaw(env, "/icon/save", { id: session.id, bytes: body.bytes, mime: body.mime });
            return json(await saved.json().catch(() => ({ error: "The picture could not be saved." })), saved.status);
          }
          case "/api/icon": {
            const id = url.searchParams.get("id") || body.id || me;
            return pictureResponse(await chatApiRaw(env, "/icon", { id }), 300);
          }
          case "/api/post": {
            if (!session) return json({ error: "sign in first" }, 401);
            const kick = await reg(env, "/kick", { id: session.id });
            if (kick && kick.kicked) return json({ error: "a fresh enforced violation blocks posting" }, 403);
            const text = String(body.body || "").trim();
            if (!text) return json({ error: "empty message" }, 400);
            const verdict = await (async () => {
              const res = await env.SPAM.get(env.SPAM.idFromName("gate"))
                .fetch(gateRequest("/check", { text, author: session.id }));
              return res.json();
            })();
            if (verdict && verdict.blocked) return json({ error: "message flagged and not posted" }, 400);
            const meFull = await reg(env, "/user", { id: session.id });
            const saved = await chatApi(env, "/post", {
              room: normalizeRoom(body.room), body: text, author: session.id,
              display: (meFull && (meFull.display || meFull.handle)) || session.id,
              flags: (verdict && verdict.bit) || 0,
            });
            return json(saved, saved && saved.error ? 400 : 200);
          }
          case "/api/report": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/report", { ...body, target: body.target, source: session.id }));
          }
          case "/api/hide-flags": {
            if (!session) return json({ error: "sign in first" }, 401);
            return json(await reg(env, "/hide-flags", { ...body, target: session.id }));
          }
          case "/api/vote-message": {
            if (!session) return json({ error: "sign in first" }, 401);
            const meFull = await reg(env, "/user", { id: session.id });
            return json(await chatApi(env, "/vote", { ...body, voter: session.id, voterBits: meFull.bits || 0 }));
          }
          case "/api/message-votes": return json(await chatApi(env, "/votes", body));
          case "/api/budget": {
            const res = await env.SPAM.get(env.SPAM.idFromName("gate")).fetch(gateRequest("/budget", {}));
            return json(await res.json());
          }
          case "/api/presence": {
            // The chat answers with counts and ages; the page wants people, so it names them
            // from the catalog and groups them into the same rings.
            const raw = await chatApi(env, "/presence", { ...body, viewer: me });
            const users = await reg(env, "/list", { viewer: me, hideFlags: true });
            const byId = new Map((users.users || []).map((u) => [u.id, u]));
            const groups = { now: [], "10m": [], "1h": [], "6h": [], "24h": [] };
            const seen = new Set();
            for (const person of raw.online || []) {
              const user = person.user ? byId.get(person.user) : null;
              if (person.user && !user) continue;             // hidden from this viewer
              if (person.user && seen.has(person.user)) continue;
              if (person.user) seen.add(person.user);
              // Anonymous visitors are named by their number, so the list reads as people.
              const row = user || { id: null, display: person.name || "Anonymous", anonymous: true, age: person.age };
              if (person.age <= 600) groups.now.push(row);
              if (person.age <= 3600) groups["10m"].push(row);
              if (person.age <= 21600) groups["1h"].push(row);
              if (person.age <= 86400) groups["6h"].push(row);
              groups["24h"].push(row);
            }
            return json({ rings: raw.rings || null, counts: raw, groups });
          }
          case "/api/trusted": {
            // People the viewer trusts, minus anyone who banned the viewer for suspicion or violation.
            const users = await reg(env, "/list", { viewer: me, hideFlags: false });
            const mine = me ? await reg(env, "/banned", { id: me }) : [];
            const list = (users.users || []).filter((u) => (u.bits & 4) && !mine.includes(u.id));
            return json({ users: list });
          }

          // ---- link collections: register, scan, summarize, list
          case "/api/links": {
            const links = await reg(env, "/links", {});
            const all = Object.values(links || {});
            const mine = me ? all.filter((l) => l.owner === me) : [];
            const others = all.filter((l) => l.owner !== me && l.visibility !== "private");
            const visible = [...mine, ...others];
            // q searches the summary, the docstring, the title and any word inside the text.
            const found = body.q ? searchRecords(visible, body.q, { limit: body.limit || 50, host: body.host || null })
              : visible.slice(0, body.limit || 100);
            return json({ mine, others, found, progress: progress(visible), q: body.q || "" });
          }
          // The slow half: summarize a few pages per call, so summaries appear over time and no
          // request ever waits on a slow site.
          case "/api/links/summarize": {
            if (!session) return json({ error: "sign in first" }, 401);
            const links = await reg(env, "/links", {});
            const records = Object.values(links || {}).filter((l) => l.owner === session.id || l.visibility !== "private");
            const done = await summarizeBatch(records, scanLink, { count: Math.min(Number(body.count) || 5, 10) });
            await reg(env, "/links/save", { links });
            return json({ done, progress: progress(records) });
          }
          // The archive: messages older than a day, in chunks a page can show.
          case "/api/archive": {
            const raw = await chatApi(env, "/history", { room: normalizeRoom(body.room), window: 30 * 86400, hideFlags: true });
            const list = Array.isArray(raw) ? raw : (raw.messages || []);
            const chunks = archiveChunks(list);
            const chunk = body.chunk ? chunks.find((c) => c.id === body.chunk) : chunks[0];
            return json({ chunks: chunks.map(({ messages, ...meta }) => meta), chunk: chunk || null });
          }
          case "/api/links/add": {
            if (!session) return json({ error: "sign in first" }, 401);
            const urls = body.url ? [body.url] : extractLinks(body.text || "").map((l) => l.url);
            if (!urls.length) return json({ error: "no link found" }, 400);
            const saved = [];
            for (const link of urls.slice(0, 5)) {
              saved.push(await addLink(env, {
                url: link, owner: session.id,
                collection: body.collection || "default",
                visibility: body.visibility || "public",
              }));
            }
            return json(saved);
          }
          case "/api/links/scan": {
            if (!session) return json({ error: "sign in first" }, 401);
            const links = await reg(env, "/links", {});
            let scanned = 0;
            for (const link of Object.values(links || {})) {
              if (link.owner !== session.id || link.fetched_at) continue;
              delete links[link.id];
              await addLink(env, { url: link.url, owner: link.owner, collection: link.collection, visibility: link.visibility });
              scanned += 1;
            }
            return json({ scanned });
          }

          default: return json({ error: "unknown api route" }, 404);
        }
      }

      // Static assets: index.html, chat.html, everything else under public/.
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return json({ error: "no static assets bound" }, 404);
    } catch (err) {
      return json({ error: String(err && err.message || err) }, 500);
    }
  },
};

// The chat is framed by spireason.neocities.org, and a SameSite=Lax cookie is never sent there. One
// wrapper, so no route has to remember: a session cookie leaves as SameSite=None; Secure.
export default {
  async fetch(request, env) {
    // The same session, offered as a header instead of a cookie (see public/chat-boot.js).
    const offered = request.headers.get("x-laegos-session");
    if (offered && /^[A-Za-z0-9_\-=]{20,4000}$/.test(offered) && !/laegos_session=/.test(request.headers.get("cookie") || "")) {
      const h = new Headers(request.headers);
      h.set("cookie", `${h.get("cookie") ? h.get("cookie") + "; " : ""}laegos_session=${offered}`);
      request = new Request(request, { headers: h });
    }
    const res = await app.fetch(request, env);
    if (res.status === 101) return res;   // a socket upgrade has no headers to rewrite
    const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (!cookies.some((c) => /^laegos_session=[^;]/.test(c))) return res;
    const headers = new Headers(res.headers);
    headers.delete("set-cookie");
    for (const c of cookies) headers.append("set-cookie",
      /^laegos_session=[^;]/.test(c) ? c.replace(/SameSite=Lax/i, "SameSite=None") : c);
    return new Response(res.body, { status: res.status, headers });
  },
};
