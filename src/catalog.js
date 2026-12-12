// The link index: what was registered, what is still to be summarized, and how to find it again.
//
// Registering a link is fast and never waits for a summary: the record is created with its URL,
// its host and its title, and a job is queued. The slow pass writes summaries over time, one page
// at a time, so a slow or dead site costs one job, not the whole registration.
//
// Search reads both halves: the summary, the docstring, the title, and any word inside the text
// the page gave us. A word index is kept beside the records so a search is a lookup, not a scan.

const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "you",
  "your", "his", "her", "its", "not", "but", "all", "any", "can", "has", "have", "had", "one", "two",
  "our", "out", "who", "why", "how", "what", "when", "where", "which", "into", "than", "then", "them",
  "they", "there", "here", "also", "more", "most", "some", "such", "only", "over", "under", "about",
  "of", "in", "on", "at", "to", "by", "as", "is", "it", "be", "or", "an", "if", "so", "no", "do",
  "up", "we", "us", "my", "me", "he", "she", "him", "them", "our", "its", "was", "were", "been"]);

export function words(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/<[^>]*>/g, " ")
    .split(/[^a-z0-9\u00c0-\u024f]+/)
    .filter((w) => w.length > 1 && w.length < 32 && !STOP.has(w));
}

// The index for one record: every word of the searchable text, once.
export function indexRecord(record) {
  const seen = new Set();
  for (const field of [record.title, record.docstring, record.summary, record.text, record.host, record.url]) {
    for (const w of words(field)) seen.add(w);
  }
  return [...seen].slice(0, 800);
}

// Which records hold which word. Stored once per write, so search is a map lookup.
export function buildIndex(records) {
  const index = {};
  for (const record of records) {
    for (const word of record.index || indexRecord(record)) {
      (index[word] = index[word] || []).push(record.id);
    }
  }
  return index;
}

// Search by any word, or by the summary. Every word of the query must be found (an AND), which is
// what a person means by typing two words; a single word finds everything holding it.
export function searchRecords(records, query, { limit = 50, host = null } = {}) {
  const list = host ? records.filter((r) => r.host === host) : records;
  const terms = words(query);
  if (!terms.length) return list.slice(0, limit);
  const byId = new Map(list.map((r) => [r.id, r]));
  let candidates = null;
  for (const term of terms) {
    const hit = new Set();
    for (const record of list) {
      const hay = [record.title, record.docstring, record.summary, record.text, record.url, record.host].join(" ").toLowerCase();
      if (hay.includes(term)) hit.add(record.id);
    }
    candidates = candidates ? new Set([...candidates].filter((id) => hit.has(id))) : hit;
    if (!candidates.size) break;
  }
  const out = [...(candidates || [])].map((id) => byId.get(id)).filter(Boolean);
  // A summary that starts with the word ranks above a mention deep inside the text.
  const rank = (r) => {
    const head = `${r.title} ${r.docstring} ${r.summary}`.toLowerCase();
    return terms.every((t) => head.includes(t)) ? 0 : 1;
  };
  return out.sort((a, b) => rank(a) - rank(b) || (b.fetched_at || 0) - (a.fetched_at || 0)).slice(0, limit);
}

// Progress: what is registered, what is waiting for its summary, what failed. It is a few numbers,
// so it can sit in a corner of the page without taking space.
export function progress(records) {
  let summarized = 0, pending = 0, failed = 0;
  for (const r of records) {
    if (r.state === "failed") failed += 1;
    else if (r.summary) summarized += 1;
    else pending += 1;
  }
  return { total: records.length, summarized, pending, failed };
}

// The slow pass: take up to `count` records with no summary and give them one. Each job is one
// fetch, and a failure is recorded rather than retried forever.
export async function summarizeBatch(records, scan, { count = 5 } = {}) {
  const queue = records.filter((r) => !r.summary && r.state !== "failed").slice(0, count);
  const done = [];
  for (const record of queue) {
    try {
      const fresh = await scan(record.url, { owner: record.owner, collection: record.collection, visibility: record.visibility });
      Object.assign(record, {
        title: fresh.title || record.title,
        docstring: fresh.docstring || record.docstring,
        summary: fresh.summary || "",
        text: fresh.text || "",
        thumbnail: fresh.thumbnail || record.thumbnail,
        fetched_at: fresh.fetched_at || Date.now(),
        state: fresh.summary ? "ready" : "empty",
      });
      record.index = indexRecord(record);
      done.push(record.id);
    } catch {
      record.state = "failed";
      done.push(record.id);
    }
  }
  return done;
}

// Chat archive: a message older than the window leaves the live room and joins the archive of its
// day, in chunks. The live room stays small, the archive stays readable in pieces.
export const ARCHIVE_AFTER = 24 * 3600 * 1000;
export const CHUNK = 50;

export function archiveKey(createdAt) {
  return new Date(createdAt).toISOString().slice(0, 10);   // one day, one chunk group
}

export function splitArchived(messages, now = Date.now(), after = ARCHIVE_AFTER) {
  const live = [], archived = [];
  for (const m of messages) ((now - (m.createdAt || 0)) > after ? archived : live).push(m);
  return { live, archived };
}

// Group archived messages into chunks per room and day, newest chunk first.
export function archiveChunks(messages, size = CHUNK) {
  const groups = new Map();
  for (const m of messages) {
    const key = `${m.room || "lobby"}|${archiveKey(m.createdAt || 0)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  const chunks = [];
  for (const [key, list] of groups) {
    const [room, day] = key.split("|");
    list.sort((a, b) => a.createdAt - b.createdAt);
    for (let i = 0; i < list.length; i += size) {
      const part = list.slice(i, i + size);
      chunks.push({
        id: `${room}:${day}:${Math.floor(i / size)}`,
        room, day, index: Math.floor(i / size),
        count: part.length,
        from: part[0].createdAt, to: part[part.length - 1].createdAt,
        messages: part,
      });
    }
  }
  return chunks.sort((a, b) => b.to - a.to);
}
