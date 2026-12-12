// One Worker: webpage, iframe chat, two MCP surfaces, OAuth, one WebSocket.
import { Registry } from "./registry.js";
import { ChatRoom } from "./chat.js";
import { SpamGate } from "./spam.js";
import { handleMcp } from "./mcp.js";
import { startAuth, finishAuth, providerList, sessionOf } from "./auth.js";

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
  const res = await registry(env).fetch(`https://registry${path}`, { method: "POST", body: JSON.stringify(body || {}) });
  return res.json();
}
async function chatApi(env, path, body) {
  const res = await chat(env).fetch(`https://chat${path}`, { method: "POST", body: JSON.stringify(body || {}) });
  return res.json();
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
          case "/api/providers": return json(providerList(env));
          case "/api/me": return json(session ? await reg(env, "/user", { id: session.id }) : { error: "anonymous" }, session ? 200 : 200);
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
            // The user's own switch: drop the bot's verification in their case, or take it back.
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
          case "/api/rooms": return json(await chatApi(env, "/rooms", {}));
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
          default: return json({ error: "unknown api route" }, 404);
        }
      }

      // Static assets: index.html, chat.html, everything else under public/.
      return env.ASSETS.fetch(request);
    } catch (err) {
      return json({ error: String(err && err.message || err) }, 500);
    }
  },
};
