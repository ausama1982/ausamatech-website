// AusamaTech dashboard API. Every request: Cloudflare Access login check → role check → action.
import { accessEmail, syncAccessPolicy } from '../../lib/access.js';
import { GitHub, HttpError } from '../../lib/github.js';
import { db, log } from '../../lib/db.js';
import { cleanStory, cleanTexts } from '../../lib/validate.js';
import { analytics, siteHealth } from '../../lib/analytics.js';

const RANK = { viewer: 1, editor: 2, owner: 3 };
const SEC = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: SEC });
const monthFile = (date) => `data/stories/${date.slice(0, 7)}.json`;
const EMAIL = /^[^\s@<>"']{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;

export async function onRequest(ctx) {
  const { request, env } = ctx;
  try {
    const email = await accessEmail(request, env);
    const DB = await db(env);
    const user = await currentUser(DB, env, email);
    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const method = request.method;

    if (method !== 'GET') {
      // Blocks requests sent from other websites (CSRF).
      const origin = request.headers.get('origin');
      if (request.headers.get('x-ausamatech') !== '1' || (origin && origin !== url.origin)) throw new HttpError(403, 'Request blocked.');
      if ((+request.headers.get('content-length') || 0) > 200_000) throw new HttpError(413, 'Too much data.');
    }
    const need = (role) => { if (RANK[user.role] < RANK[role]) throw new HttpError(403, `This needs the ${role} role. Your role: ${user.role}.`); };
    const body = async () => { try { return await request.json(); } catch { throw new HttpError(400, 'Bad request.'); } };
    const ctxw = { env, DB, user, email };

    const [r0, r1] = parts;
    if (r0 === 'me' && method === 'GET') return json({ email, role: user.role });

    if (r0 === 'stories') {
      if (method === 'GET' && !r1) { need('viewer'); return json(await listStories(env)); }
      if (method === 'POST' && !r1) { need('editor'); return json(await addStory(ctxw, await body()), 201); }
      if (method === 'PUT' && r1) { need('editor'); return json(await updateStory(ctxw, r1, await body())); }
      if (method === 'DELETE' && r1) { need('editor'); return json(await deleteStory(ctxw, r1)); }
    }
    if (r0 === 'texts') {
      if (method === 'GET') { need('viewer'); return json(await getTexts(env)); }
      if (method === 'PUT') { need('editor'); return json(await saveTexts(ctxw, await body())); }
    }
    if (r0 === 'analytics' && method === 'GET') {
      need('viewer');
      const days = [7, 30, 90, 365].includes(+url.searchParams.get('days')) ? +url.searchParams.get('days') : 30;
      // Keeps the database small: visit events older than 400 days are removed.
      ctx.waitUntil(DB.prepare('DELETE FROM events WHERE ts < ?').bind(Date.now() - 400 * 864e5).run().catch(() => {}));
      return json(await analytics(DB, days));
    }
    if (r0 === 'health' && method === 'GET') { need('viewer'); return json(await siteHealth()); }
    if (r0 === 'updates' && method === 'GET') { need('viewer'); return json(await updates(env)); }
    if (r0 === 'activity' && method === 'GET') {
      need('viewer');
      const rows = await DB.prepare('SELECT ts,email,action,detail FROM activity ORDER BY ts DESC LIMIT 300').all();
      return json(rows.results);
    }
    if (r0 === 'users') {
      need('owner');
      if (method === 'GET') return json(await listUsers(DB, env));
      if (method === 'POST') return json(await addUser(ctxw, await body()), 201);
      if (method === 'PUT' && r1) return json(await setRole(ctxw, r1, await body()));
      if (method === 'DELETE' && r1) return json(await removeUser(ctxw, r1));
    }
    throw new HttpError(404, 'Not found.');
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    return json({ error: status === 500 ? 'Something went wrong. Please try again.' : e.message }, status);
  }
}

async function currentUser(DB, env, email) {
  let u = await DB.prepare('SELECT email, role FROM users WHERE email=?').bind(email).first();
  const owner = (env.OWNER_EMAIL || '').toLowerCase();
  if (!u && owner && email === owner) {
    await DB.prepare("INSERT OR IGNORE INTO users (email, role, added_by, added_at) VALUES (?, 'owner', 'setup', ?)").bind(email, Date.now()).run();
    u = { email, role: 'owner' };
  }
  if (!u) throw new HttpError(403, `${email} is signed in but has no access to the dashboard. Ask the owner to add you.`);
  DB.prepare('UPDATE users SET last_seen=? WHERE email=?').bind(Date.now(), email).run().catch(() => {});
  return u;
}

// ---- Stories (data/stories/YYYY-MM.json in GitHub; the website rebuilds itself after each save) ----
async function listStories(env) {
  const gh = new GitHub(env);
  const files = (await gh.list('data/stories')).filter((f) => /^\d{4}-\d{2}\.json$/.test(f.name)).sort((a, b) => (a.name < b.name ? 1 : -1));
  const all = [];
  for (const f of files) {
    const { data } = await gh.readJSON(f.path);
    for (const s of data) all.push(s);
  }
  return all;
}

async function withMonth(gh, path, change, message) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let list = [], sha;
    try { const f = await gh.readJSON(path); list = f.data; sha = f.sha; } catch (e) { if (!/404/.test(e.message)) throw e; }
    const next = change(list);
    try {
      if (next.length) await gh.write(path, JSON.stringify(next, null, 2) + '\n', sha, message);
      else if (sha) await gh.remove(path, sha, message);
      return;
    } catch (e) { if (e.status !== 409 || attempt) throw e; }
  }
}

async function exists(env, id) {
  return (await listStories(env)).find((s) => s.id === id);
}

async function addStory({ env, DB, email }, input) {
  const { story, errors } = cleanStory(input);
  if (errors.length) throw new HttpError(400, errors.join(' '));
  const gh = new GitHub(env);
  if (await exists(env, story.id)) throw new HttpError(409, `A story with the ID "${story.id}" already exists.`);
  await withMonth(gh, monthFile(story.date), (list) => [story, ...list], `Dashboard: add story ${story.id} (${email})`);
  await log(env, email, 'Added story', story.id);
  return { ok: true, story };
}

async function updateStory({ env, email }, id, input) {
  const { story, errors } = cleanStory({ ...input, id });
  if (errors.length) throw new HttpError(400, errors.join(' '));
  const gh = new GitHub(env);
  const old = await exists(env, id);
  if (!old) throw new HttpError(404, 'Story not found. It may have been deleted.');
  const msg = `Dashboard: edit story ${id} (${email})`;
  if (monthFile(old.date) === monthFile(story.date)) {
    await withMonth(gh, monthFile(story.date), (list) => list.map((s) => (s.id === id ? story : s)), msg);
  } else {
    await withMonth(gh, monthFile(story.date), (list) => [story, ...list.filter((s) => s.id !== id)], msg);
    await withMonth(gh, monthFile(old.date), (list) => list.filter((s) => s.id !== id), msg);
  }
  const what = story.hidden && !old.hidden ? 'Hid story' : !story.hidden && old.hidden ? 'Showed story' : 'Edited story';
  await log(env, email, what, id);
  return { ok: true, story };
}

async function deleteStory({ env, email }, id) {
  const gh = new GitHub(env);
  const old = await exists(env, id);
  if (!old) throw new HttpError(404, 'Story not found.');
  await withMonth(gh, monthFile(old.date), (list) => list.filter((s) => s.id !== id), `Dashboard: delete story ${id} (${email})`);
  await log(env, email, 'Deleted story', `${id}: ${old.en?.[0] || ''}`);
  return { ok: true };
}

// ---- Site texts (data/texts.json); English defaults also live in site/index.html ----
async function getTexts(env) {
  const gh = new GitHub(env);
  const [{ data }, tpl] = await Promise.all([gh.readJSON('data/texts.json'), gh.read('site/index.html')]);
  const defaults = {};
  for (const m of tpl.text.matchAll(/data-t="([A-Za-z0-9_]+)"[^>]*>([^<]*)</g)) defaults[m[1]] ??= m[2].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  return { texts: data, defaults };
}

async function saveTexts({ env, email }, input) {
  const { texts, errors } = cleanTexts(input);
  if (errors.length) throw new HttpError(400, errors.join(' '));
  const gh = new GitHub(env);
  const cur = await gh.readJSON('data/texts.json');
  const changed = ['en', 'ar'].flatMap((l) => Object.keys({ ...cur.data[l], ...texts[l] }).filter((k) => (cur.data[l]?.[k] ?? '') !== (texts[l][k] ?? '')).map((k) => `${k} (${l})`));
  if (!changed.length) return { ok: true, changed: [] };
  await gh.write('data/texts.json', JSON.stringify(texts, null, 2) + '\n', cur.sha, `Dashboard: edit site texts (${email})`);
  await log(env, email, 'Edited site texts', changed.join(', '));
  return { ok: true, changed };
}

// ---- Recent website updates and whether Cloudflare published them ----
async function updates(env) {
  const gh = new GitHub(env);
  const commits = await gh.commits(12);
  const top = commits.slice(0, 4);
  const states = await Promise.all(top.map((c) => gh.status(c.sha)));
  return commits.map((c, i) => ({ sha: c.sha.slice(0, 7), message: c.commit.message.split('\n')[0], by: c.commit.author?.name, at: c.commit.author?.date, publish: states[i] || null }));
}

// ---- Users and roles (owner only). Access keeps the sign-in list; D1 keeps the roles. ----
async function listUsers(DB, env) {
  const r = await DB.prepare('SELECT email, role, added_by, added_at, last_seen FROM users ORDER BY added_at').all();
  return { users: r.results, mfaLink: env.ACCESS_TEAM ? `https://${env.ACCESS_TEAM}.cloudflareaccess.com/AddMfaDevice` : null, syncReady: !!(env.CF_API_TOKEN && env.ACCESS_POLICY_ID) };
}

async function allEmails(DB) {
  return (await DB.prepare('SELECT email FROM users').all()).results.map((r) => r.email);
}

async function addUser({ env, DB, email }, input) {
  const who = String(input.email || '').trim().toLowerCase();
  const role = input.role;
  if (!EMAIL.test(who)) throw new HttpError(400, 'Enter a valid e-mail address.');
  if (!['editor', 'viewer', 'owner'].includes(role)) throw new HttpError(400, 'Choose a role.');
  const n = (await DB.prepare('SELECT COUNT(*) n FROM users').first()).n;
  if (n >= 10) throw new HttpError(400, 'The dashboard allows up to 10 users.');
  if (await DB.prepare('SELECT 1 FROM users WHERE email=?').bind(who).first()) throw new HttpError(409, 'This person already has access.');
  const sync = await syncAccessPolicy(env, [...(await allEmails(DB)), who]);
  await DB.prepare('INSERT INTO users (email, role, added_by, added_at) VALUES (?,?,?,?)').bind(who, role, email, Date.now()).run();
  await log(env, email, 'Added user', `${who} as ${role}`);
  return { ok: true, ...sync };
}

async function setRole({ env, DB, email }, who, input) {
  who = who.toLowerCase();
  if (!['editor', 'viewer', 'owner'].includes(input.role)) throw new HttpError(400, 'Choose a role.');
  if (who === email && input.role !== 'owner') throw new HttpError(400, 'You cannot lower your own role.');
  const r = await DB.prepare('UPDATE users SET role=? WHERE email=?').bind(input.role, who).run();
  if (!r.meta.changes) throw new HttpError(404, 'User not found.');
  await log(env, email, 'Changed role', `${who} → ${input.role}`);
  return { ok: true };
}

async function removeUser({ env, DB, email }, who) {
  who = who.toLowerCase();
  if (who === email) throw new HttpError(400, 'You cannot remove yourself.');
  if (who === (env.OWNER_EMAIL || '').toLowerCase()) throw new HttpError(400, 'The main owner cannot be removed.');
  const sync = await syncAccessPolicy(env, (await allEmails(DB)).filter((e) => e !== who));
  const r = await DB.prepare('DELETE FROM users WHERE email=?').bind(who).run();
  if (!r.meta.changes) throw new HttpError(404, 'User not found.');
  await log(env, email, 'Removed user', who);
  return { ok: true, ...sync };
}
