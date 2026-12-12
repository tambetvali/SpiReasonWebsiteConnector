// One entry point: webpage, iframe chat, two MCP surfaces, OAuth, one WebSocket.
// It runs on Cloudflare Workers (Durable Objects) and on Node (Render) through `run.js`,
// because it only ever asks `env.REGISTRY`, `env.CHAT` and `env.SPAM` for a `fetch`.
import { Registry } from "./registry.js";
import { ChatRoom } from "./chat.js";
import { SpamGate } from "./spam.js";
import { handleMcp } from "./mcp.js";
import { startAuth, finishAuth, providerList, sessionOf } from "./auth.js";
import { ROOM_KINDS, roomId, canReadRoom, canWriteRoom, canCreateRoom } from "./store.js";
import { extractLinks } from "./links.js";
import { ownView, ecosystemBrief } from "./ecosystem.js";
import { scanLink, linkId } from "./scanner.js";

export { Registry, ChatRoom, SpamGate };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}

function registry(env) {
  return env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
}
function chat(env) {
  return env.CHAT.get(env.CHAT.idFromName("lobby"));
}
async function reg(env, path, body) {
  // A route name rather than a URL, so a Node store can answer it without parsing a URL.
  const res = await registry(env).fetch({ method: "POST", url: `https://registry${path}`,
    json: async () => body || {} });
  return res.json();
}
async function chatApi(env, path, body) {
  const res = await chat(env).fetch(`https://chat${path}`, { method: "POST", body: JSON.stringify(body || {}) });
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

async function addLink(env, { url, owner, collection = "default", visibility = "public" }) {
  const links = await reg(env, "/links", {});
  const id = linkId(url);
  if (links[id]) return links[id];
  const record = await scanLink(url, { owner, collection, visibility });
  links[record.id] = record;
  await reg(env, "/links/save", { links });
  return record;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === "/ws") {
        const room = url.searchParams.get("room") || "lobby";
        const forward = new URL(`https://chat/ws?room=${encodeURIComponent(room)}`);
        for (const [k, v] of url.searchParams) forward.searchParams.set(k, v);
        return chat(env).fetch(forward, request);
      }

      if (path.startsWith("/mcp/")) {
        const mode = path.slice(5);
        if (mode !== "view" && mode !== "edit") return json({ error: "use /mcp/view or /mcp/edit" }, 404);
        return handleMcp(request, env, mode);
      }

      if (path.startsWith("/auth/")) {
        const parts = path.split("/").filter(Boolean); // auth, key, [callback]
        const key = parts[1];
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
          case "/api/me": return json(session ? await reg(env, "/user", { id: session.id }) : { error: "anonymous" });
          case "/api/own-view": {
            // The one control a user cannot switch off: an enforced violation.
            const user = me ? await reg(env, "/user", { id: me }) : null;
            return json(ownView(user));
          }
          case "/api/ecosystem": return json(ecosystemBrief());
          case "/api/catalog": return json(await reg(env, "/list", { viewer: me, ...body }));
          case "/api/user": return json(await reg(env, "/user", body));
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
            const res = await env.SPAM.get(env.SPAM.idFromName("gate")).fetch("https://gate/budget", { method: "POST", body: "{}" });
            return json(await res.json());
          }
          case "/api/presence": {
            return json(await chatApi(env, "/presence", { ...body, viewer: me }));
          }

          // ---- link collections: register, scan, summarize, list
          case "/api/links": {
            const links = await reg(env, "/links", {});
            const list = Object.values(links || {});
            const mine = me ? list.filter((l) => l.owner === me) : [];
            const others = list.filter((l) => l.owner !== me && l.visibility !== "private");
            return json({ mine, others });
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
