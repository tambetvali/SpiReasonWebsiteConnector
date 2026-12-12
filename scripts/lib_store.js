// One way to reach the store from a script: the same persistence choice the server makes
// (Postgres, MongoDB Atlas, or JSON files), without opening a port.
import { NodeRegistry } from "../src/run.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

export async function openStore(env = process.env) {
  let col;
  if (env.DATABASE_URL) {
    const pg = require("pg");
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 2 });
    col = {
      async read(name, fallback) {
        await pool.query("CREATE TABLE IF NOT EXISTS kv (k text primary key, v jsonb not null)");
        const res = await pool.query("SELECT v FROM kv WHERE k = $1", [name]);
        return res.rows.length ? res.rows[0].v : fallback;
      },
      async write(name, value) {
        await pool.query("CREATE TABLE IF NOT EXISTS kv (k text primary key, v jsonb not null)");
        await pool.query("INSERT INTO kv (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = excluded.v",
          [name, JSON.stringify(value)]);
      },
    };
  } else if (env.MONGODB_URI) {
    const { MongoClient } = require("mongodb");
    const client = new MongoClient(env.MONGODB_URI);
    await client.connect();
    const db = client.db(env.MONGODB_DB || "laegos");
    col = {
      async read(name, fallback) {
        const doc = await db.collection("kv").findOne({ _id: name });
        return doc ? doc.v : fallback;
      },
      async write(name, value) {
        await db.collection("kv").updateOne({ _id: name }, { $set: { v: value } }, { upsert: true });
      },
    };
  } else {
    const { default: JsonFile } = await import("../src/jsonfile.js");
    col = new JsonFile(env.STORE_DIR || "./data");
  }
  const store = new NodeRegistry(col);
  // The registry's routes take a Request; these are the same calls in one line for scripts.
  const call = async (path, body) => {
    const res = await store.fetch({ method: "POST", url: `https://registry${path}`,
      json: async () => body || {} });
    return res.json();
  };
  const scan = async (url, { owner, collection = "default", visibility = "public" } = {}) => {
    const links = await call("/links", {});
    const id = `l-${Buffer.from(url).toString("base64").replace(/[^a-zA-Z0-9]/g, "").slice(0, 24)}`;
    if (links[id]) return links[id];
    const { scanLink } = await import("../src/scanner.js");
    const record = await scanLink(url, { owner, collection, visibility });
    links[id] = record;
    await call("/links/save", { links });
    return record;
  };
  return { col, registry: { ...store, json: call, scan }, call, scan };
}
