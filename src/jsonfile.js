// JSON-file persistence: no database at all, for a laptop run or a quick look.
// The server uses the copy in src/run.js; scripts and tests use this one.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default class JsonFile {
  constructor(dir = "./data") { this.dir = dir; this.cache = new Map(); }

  async read(name, fallback) {
    if (this.cache.has(name)) return this.cache.get(name);
    const path = join(this.dir, `${name}.json`);
    let value = fallback;
    if (existsSync(path)) {
      try { value = JSON.parse(await readFile(path, "utf8")); } catch { value = fallback; }
    }
    this.cache.set(name, value);
    return value;
  }

  async write(name, value) {
    this.cache.set(name, value);
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, `${name}.json`), JSON.stringify(value));
  }
}
