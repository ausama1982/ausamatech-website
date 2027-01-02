// Builds the public AusamaTech website into dist/ (run by Cloudflare Pages: `node build.mjs`).
// Source of truth:
//   site/index.html        page template (look, layout, scripts)
//   data/texts.json        interface texts in English and Arabic
//   data/stories/YYYY-MM.json  stories, one file per month, newest first
// Output:
//   dist/index.html        the page, with the newest INLINE stories built in (fast first load)
//   dist/archive/*.json    older stories, loaded only when a visitor asks for them
import fs from 'node:fs';
import path from 'node:path';

const INLINE = 40; // stories built into the page itself
const out = 'dist';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copy = (from, to) => fs.cpSync(from, path.join(out, to ?? path.basename(from)), { recursive: true });

// Old layout (before the dashboard): publish the root files as they are.
if (!fs.existsSync('data/stories')) {
  for (const f of ['index.html', '_headers', 'brand']) if (fs.existsSync(f)) copy(f);
  console.log('Built (legacy layout).');
  process.exit(0);
}

const fail = (msg) => { console.error('BUILD FAILED: ' + msg); process.exit(1); };
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { fail(`${f}: ${e.message}`); } };

const texts = readJSON('data/texts.json');
const files = fs.readdirSync('data/stories').filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().reverse();
let all = [];
for (const f of files) all = all.concat(readJSON(path.join('data/stories', f)).map((s) => ({ ...s, _file: f })));

// Check every story before publishing anything.
const TOPICS = ['ai', 'security', 'it', 'cloud', 'fintech', 'ngo'];
const seen = new Set();
const okUrl = (u) => typeof u === 'string' && /^https:\/\/[^\s<>"']+$/.test(u);
for (const s of all) {
  const where = `story "${s.id}" in ${s._file}`;
  if (!/^[A-Za-z0-9-]{2,80}$/.test(s.id || '')) fail(`${where}: bad id`);
  if (seen.has(s.id)) fail(`${where}: id used twice`);
  seen.add(s.id);
  if (!TOPICS.includes(s.topic)) fail(`${where}: unknown topic`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) fail(`${where}: bad date`);
  if (s._file.slice(0, 7) !== s.date.slice(0, 7)) fail(`${where}: date is not in this month's file`);
  for (const l of ['en', 'ar']) if (!Array.isArray(s[l]) || s[l].length !== 3 || s[l].some((x) => typeof x !== 'string' || !x.trim())) fail(`${where}: ${l} needs title, text and takeaway`);
  if (!Array.isArray(s.src) || !s.src.length || s.src.some((x) => !Array.isArray(x) || !x[0] || !okUrl(x[1]))) fail(`${where}: needs at least one original source with an https link`);
  if (s.via && (!Array.isArray(s.via) || !s.via[0] || !okUrl(s.via[1]))) fail(`${where}: bad via link`);
  if (s.fb && !okUrl(s.fb)) fail(`${where}: bad Facebook link`);
  if (s.at && isNaN(Date.parse(s.at))) fail(`${where}: bad release time`);
  if (s.hidden !== undefined && typeof s.hidden !== 'boolean') fail(`${where}: hidden must be true or false`);
}

// Newest first (stable: keeps the file order for stories on the same day).
const key = (s) => s.at ? new Date(s.at).toISOString() : s.date + 'T23:59';
all = all.map((s, i) => [s, i]).sort((a, b) => (key(b[0]) > key(a[0]) ? 1 : key(b[0]) < key(a[0]) ? -1 : a[1] - b[1])).map((x) => x[0]);
const pub = all.filter((s) => !s.hidden).map(({ _file, hidden, ...s }) => s);

const inline = pub.slice(0, INLINE);
const rest = pub.slice(INLINE);
const months = {};
for (const s of rest) (months[s.date.slice(0, 7)] ??= []).push(s);
const archive = Object.keys(months).sort().reverse().map((m) => ({ m, n: months[m].length }));

// JSON that is safe to place inside <script type="application/json">.
const safe = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

let html = fs.readFileSync('site/index.html', 'utf8');
for (const [mark, val] of [['TEXTS', texts], ['STORIES', inline], ['ARCHIVE', archive]]) {
  const token = `<!--${mark}-->`;
  if (!html.includes(token)) fail(`site/index.html is missing ${token}`);
  html = html.replace(token, () => safe(val));
}
fs.writeFileSync(path.join(out, 'index.html'), html);

fs.mkdirSync(path.join(out, 'archive'), { recursive: true });
for (const [m, list] of Object.entries(months)) fs.writeFileSync(path.join(out, 'archive', m + '.json'), JSON.stringify(list));

for (const f of ['_headers', '_routes.json', 'brand']) if (fs.existsSync(path.join('site', f))) copy(path.join('site', f), f);

console.log(`Built: ${pub.length} stories (${inline.length} in the page, ${rest.length} in ${archive.length} archive files), ${all.length - pub.length} hidden.`);
