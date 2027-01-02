// D1 tables used by the dashboard (binding DB, shared with the public site's visit statistics).
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, type TEXT NOT NULL, story TEXT, ref TEXT, lang TEXT, country TEXT, device TEXT, browser TEXT, os TEXT, visitor TEXT, lcp INTEGER, cls REAL, inp INTEGER, ttfb INTEGER, target TEXT)',
  'CREATE INDEX IF NOT EXISTS ev_day ON events(day, type)',
  'CREATE INDEX IF NOT EXISTS ev_story ON events(story)',
  "CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('owner','editor','viewer')), added_by TEXT, added_at INTEGER, last_seen INTEGER)",
  'CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, email TEXT NOT NULL, action TEXT NOT NULL, detail TEXT)',
  'CREATE INDEX IF NOT EXISTS act_ts ON activity(ts)',
];

let ready = false;
export async function db(env) {
  if (!env.DB) throw Object.assign(new Error('The dashboard database (D1 binding DB) is not connected yet.'), { status: 503 });
  if (!ready) {
    await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
    ready = true;
  }
  return env.DB;
}

export async function log(env, email, action, detail = '') {
  try { await env.DB.prepare('INSERT INTO activity (ts,email,action,detail) VALUES (?,?,?,?)').bind(Date.now(), email, action, String(detail).slice(0, 500)).run(); } catch {}
}
