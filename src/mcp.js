// MCP servers over streamable HTTP, one Worker, two surfaces:
//   /mcp/view  read-only (no login)   /mcp/edit  read + write (bearer token)
// JSON-RPC 2.0: initialize, tools/list, tools/call, ping.

const PROTOCOL = "2025-06-18";

import { getMainLinks, ecosystemBrief } from "./ecosystem.js";

const TOOLS_VIEW = [
  {
    name: "get_main_links",
    description: "The Laegna/SpiReason ecosystem's own three primary links (home, collections, studybook) and the special two (symbolics, licence), in the same shape as lagos-mcp.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "ecosystem_brief",
    description: "What this connector is, its two modes (view without login, edit with a login), its conventions, and the rule about Notion sources versus Notaku readers.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_links",
    description: "Registered links with their summaries and thumbnails. Notion sources carry the Notaku reader link as the user's alternative.",
    inputSchema: {
      type: "object",
      properties: {
        verbose: { type: "boolean", description: "Include boring and suspicious links (default false)." },
        owner: { type: "string" },
      },
    },
  },
  {
    name: "get_link",
    description: "One link's summary, docstring, thumbnail and the for-human / for-AI pair.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "list_users",
    description: "Visible users with their six-bit status: lower trigram = Interesting/Verified/Trust, upper trigram = Boring/Suspicious/Violation; the King Wen hexagram names them.",
    inputSchema: {
      type: "object",
      properties: {
        axis: { type: "string", enum: ["strength", "trust", "verified", "interesting"] },
        direction: { type: "string", enum: ["asc", "desc"], description: "asc = larger-first, desc = smaller-first" },
        hideFlags: { type: "boolean", description: "Hide boring and suspicious bits (default true)." },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "get_user",
    description: "One user's profile: positive bits, flag bits, hexagram, visibility switches.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "list_rooms",
    description: "Chat rooms with message counts and last activity.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "read_messages",
    description: "Messages of a room: last 10 minutes (window 600) or last hour (window 3600), sorted by time or by interest / trust / verification.",
    inputSchema: {
      type: "object",
      properties: {
        room: { type: "string" },
        window: { type: "number", enum: [600, 3600, 21600, 86400] },
        sort: { type: "string", enum: ["time", "interest", "trust", "verification"] },
        hideFlags: { type: "boolean" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "presence",
    description: "Active users, and the 10 minute / 1 hour / 6 hour / 24 hour rings.",
    inputSchema: { type: "object", properties: { room: { type: "string" } } },
  },
];

const TOOLS_EDIT = [
  ...TOOLS_VIEW,
  {
    name: "set_status",
    description: "Change a user's status line.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, status: { type: "string" } }, required: ["id", "status"] },
  },
  {
    name: "set_bits",
    description: "Give a user the three positive bits: interesting, verified, trust.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, interesting: { type: "boolean" }, verified: { type: "boolean" }, trust: { type: "boolean" } },
      required: ["id"],
    },
  },
  {
    name: "report",
    description: "Report a user with one of the flag bits: boring, suspicious, violation. A violation from a trusted reporter is enforced.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, kind: { type: "string", enum: ["boring", "suspicious", "violation"] }, reason: { type: "string" } },
      required: ["id", "kind"],
    },
  },
  {
    name: "hide_flags",
    description: "Hide boring and suspicious bits in all cases; a violation only when it is not enforced.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, kinds: { type: "array", items: { type: "string" } } }, required: ["id"] },
  },
  {
    name: "set_visibility",
    description: "Set visibility of a score axis, of presence, of the catalog entry, chat, or the bot's verification in this user's case.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        axis: { type: "string", enum: ["trust", "verified", "interesting"] },
        shown: { type: "boolean" },
        presenceVisible: { type: "boolean" },
        visible: { type: "boolean" },
        chatEnabled: { type: "boolean" },
        botVerified: { type: "boolean" },
      },
      required: ["id"],
    },
  },
  {
    name: "post_message",
    description: "Post a message to a chat room as the authenticated user, if chat is enabled and no fresh violation is enforced on them.",
    inputSchema: { type: "object", properties: { room: { type: "string" }, body: { type: "string" } }, required: ["body"] },
  },
];

function rpc(id, result) {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function reg(env, path, body) {
  const stub = env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
  const res = await stub.fetch(`https://registry${path}`, { method: "POST", body: JSON.stringify(body || {}) });
  return res.json();
}

async function chat(env, path, body) {
  const stub = env.CHAT.get(env.CHAT.idFromName("lobby"));
  const res = await stub.fetch(`https://chat${path}`, { method: "POST", body: JSON.stringify(body || {}) });
  return res.json();
}

async function gate(env, path, body) {
  const stub = env.SPAM.get(env.SPAM.idFromName("gate"));
  const res = await stub.fetch(`https://gate${path}`, { method: "POST", body: JSON.stringify(body || {}) });
  return res.json();
}

function text(content) {
  return { content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content, null, 2) }] };
}

async function runTool(env, name, args, actor) {
  switch (name) {
    case "get_main_links": return text(getMainLinks());
    case "ecosystem_brief": return text(ecosystemBrief());
    case "list_links": {
      const links = await reg(env, "/links", {});
      const list = Object.values(links || {}).filter((l) => !args.owner || l.owner === args.owner);
      const visible = args.verbose ? list : list.filter((l) => !(Number(l.flags || 0) & 24));
      return text(visible.map((l) => ({
        id: l.id, url: l.url, host: l.host, kind: l.kind, title: l.title,
        docstring: l.docstring, summary: l.summary, thumbnail: l.thumbnail,
        forHuman: l.forHuman || null, forAi: l.forAi || null, userAlternative: l.alternate || null,
      })));
    }
    case "get_link": {
      const links = await reg(env, "/links", {});
      const link = (links || {})[args.id];
      if (!link) throw new Error(`no link ${args.id}`);
      return text(link);
    }
    case "list_users": return text(await reg(env, "/list", { hideFlags: true, ...args }));
    case "get_user": return text(await reg(env, "/user", args));
    case "list_rooms": return text(await chat(env, "/rooms", {}));
    case "read_messages": return text(await chat(env, "/history", args));
    case "presence": return text(await chat(env, "/presence", args));
    case "set_status": return text(await reg(env, "/status", args));
    case "set_bits": return text(await reg(env, "/bits", { ...args, source: actor }));
    case "report": return text(await reg(env, "/report", { ...args, source: actor }));
    case "hide_flags": return text(await reg(env, "/hide-flags", args));
    case "set_visibility": return text(await reg(env, "/visibility", args));
    case "post_message": {
      const kick = await reg(env, "/kick", { id: actor });
      if (kick.kicked) throw new Error("this account has a fresh enforced violation; posting is blocked");
      const verdict = await gate(env, "/check", { text: args.body, author: actor });
      if (verdict.blocked) throw new Error("message flagged and not posted");
      return text(await chat(env, "/post", { room: args.room, body: args.body, author: actor, display: actor, flags: verdict.bit || 0 }));
    }
    default: throw new Error(`unknown tool ${name}`);
  }
}

async function peekMethod(request) {
  try {
    const body = await request.clone().json();
    return Array.isArray(body) ? body[0] && body[0].method : body && body.method;
  } catch {
    return null;
  }
}

// Opened in a browser, an MCP surface explains itself and offers the address in one click,
// rather than answering 405 to a human who followed a link.
export function pluginPage(mode, request) {
  const origin = new URL(request.url).origin;
  const view = mode === "view";
  const body = `<!doctype html><meta charset="utf-8"><title>MCP ${mode} — LaeGOS Connector</title>
<body style="font:15px/1.65 ui-serif,Georgia,serif;background:#101a2e;color:#f2e6c8;padding:2rem;max-width:46rem">
<h1 style="font-size:1.3rem;margin:0 0 .3rem">${view ? "ChatViewPlug" : "ChatEditPlug"}</h1>
<p style="color:#b9a878;margin:0 0 .6rem;font-size:.85rem;letter-spacing:.08em;text-transform:uppercase">MCP ${mode} surface</p>
<p style="color:#b9a878;margin:0 0 1rem">${view
    ? "Read-only. No login: anyone who can read the page can ask who is here, which rooms exist and what was said."
    : "Read and write. It takes your passport, so an AI can change your status, rate users and post for you."}</p>
<p>This address speaks JSON-RPC over POST. Add it as a custom connector in the AI client:</p>
<pre style="background:#16233c;padding:.9rem;border-radius:8px;word-break:break-all">${origin}/mcp/${mode}</pre>
<p><a style="color:#e8c76a" href="${origin}/">Site</a> · <a style="color:#e8c76a" href="${origin}/chat">Chat</a> · <a style="color:#e8c76a" href="${origin}/api/plugin/manifest">manifest</a> · <a style="color:#e8c76a" href="${origin}/api/plugin/openapi.json">OpenAPI</a></p>
<script>navigator.clipboard && navigator.clipboard.writeText(location.origin + "/mcp/${mode}").catch(() => {});</script>`;
  return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
}

export async function handleMcp(request, env, mode) {
  const actor = request.headers.get("x-laegos-actor") || null;
  // Listing tools is what a client does while it is being added, before any token exists;
  // only calling a write tool needs the actor.
  const listing = await peekMethod(request);
  if (mode === "edit" && !actor && listing !== "tools/list" && listing !== "initialize" && listing !== "ping") {
    return new Response(JSON.stringify({ error: "the edit surface needs an authenticated actor (bearer token)" }), {
      status: 401,
      headers: { "content-type": "application/json", "www-authenticate": 'Bearer realm="laegos"' },
    });
  }
  if (request.method === "GET") {
    // A browser following the link gets a page that explains and copies the address; a
    // program that opens a stream gets the honest answer.
    const ua = request.headers.get("user-agent") || "";
    if (/mozilla|chrome|safari|edg|firefox/i.test(ua) && !/curl|python|node|okhttp|axios/i.test(ua)) {
      return pluginPage(mode, request);
    }
    return new Response("POST JSON-RPC here; no server-initiated event stream.", { status: 405, headers: { allow: "POST" } });
  }
  if (request.method !== "POST") return new Response("method not allowed", { status: 405 });

  let payload;
  try { payload = await request.json(); } catch { return new Response("bad json", { status: 400 }); }
  const batch = Array.isArray(payload) ? payload : [payload];
  const out = [];
  for (const msg of batch) {
    const { id, method, params } = msg || {};
    if (method === "initialize") {
      out.push(rpc(id, {
        protocolVersion: PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: mode === "edit" ? "laegos-connector-edit" : "laegos-connector-view", version: "2.0.0" },
        instructions: mode === "edit"
          ? "Read and write access to LaeGOS Connector: users, six-bit status, reports, visibility and chat."
          : "Read-only access to LaeGOS Connector: users, catalog, rooms, messages, presence.",
      }));
    } else if (method === "notifications/initialized" || method === "notifications/cancelled") {
      continue;
    } else if (method === "ping") {
      out.push(rpc(id, {}));
    } else if (method === "tools/list") {
      out.push(rpc(id, { tools: mode === "edit" ? TOOLS_EDIT : TOOLS_VIEW }));
    } else if (method === "tools/call") {
      try {
        out.push(rpc(id, await runTool(env, params?.name, params?.arguments || {}, actor)));
      } catch (err) {
        out.push(rpcError(id, -32603, String(err && err.message || err)));
      }
    } else {
      out.push(rpcError(id, -32601, `method not found: ${method}`));
    }
  }
  return new Response(JSON.stringify(batch.length === 1 ? out[0] : out), {
    headers: { "content-type": "application/json", "mcp-protocol-version": PROTOCOL },
  });
}
