// Same rules as build.mjs, so the dashboard never saves a story that would stop the website from building.
export const TOPICS = ['ai', 'security', 'it', 'cloud', 'fintech', 'ngo'];
const okUrl = (u) => typeof u === 'string' && u.length < 2000 && /^https:\/\/[^\s<>"']+$/.test(u);
const txt = (x, max) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;

export function cleanStory(input) {
  const e = [];
  const s = {};
  s.id = String(input.id || '').trim();
  if (!/^[A-Za-z0-9-]{2,80}$/.test(s.id)) e.push('ID: use 2–80 letters, digits or hyphens.');
  s.topic = input.topic;
  if (!TOPICS.includes(s.topic)) e.push('Topic: choose one of the topics.');
  s.date = String(input.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || isNaN(Date.parse(s.date))) e.push('Date: use YYYY-MM-DD.');
  if (input.at) {
    s.at = String(input.at);
    if (isNaN(Date.parse(s.at))) e.push('Release time: not a valid date and time.');
  }
  for (const l of ['en', 'ar']) {
    const a = Array.isArray(input[l]) ? input[l].map((x) => String(x ?? '').trim()) : [];
    const name = l === 'en' ? 'English' : 'Arabic';
    if (!txt(a[0], 300)) e.push(`${name} title is required (up to 300 characters).`);
    if (!txt(a[1], 3000)) e.push(`${name} text is required (up to 3000 characters).`);
    if (!txt(a[2], 1500)) e.push(`${name} takeaway is required (up to 1500 characters).`);
    s[l] = a.slice(0, 3);
  }
  const src = Array.isArray(input.src) ? input.src.filter((x) => x && (x[0] || x[1])).map((x) => [String(x[0] || '').trim(), String(x[1] || '').trim()]) : [];
  if (!src.length) e.push('Add at least one original source.');
  src.forEach((x, i) => { if (!txt(x[0], 200) || !okUrl(x[1])) e.push(`Source ${i + 1}: needs a name and an https:// link.`); });
  s.src = src;
  if (input.via && (input.via[0] || input.via[1])) {
    s.via = [String(input.via[0] || '').trim(), String(input.via[1] || '').trim()];
    if (!txt(s.via[0], 200) || !okUrl(s.via[1])) e.push('"Also reported by": needs a name and an https:// link.');
  }
  if (input.fb) {
    s.fb = String(input.fb).trim();
    if (!okUrl(s.fb) || !/^https:\/\/(www\.|m\.)?facebook\.com\//.test(s.fb)) e.push('Facebook link must start with https://www.facebook.com/.');
  }
  if (input.hidden) s.hidden = true;
  return { story: s, errors: e };
}

export function cleanTexts(input) {
  const e = [];
  const out = { en: {}, ar: {} };
  for (const l of ['en', 'ar']) {
    const obj = input && typeof input[l] === 'object' ? input[l] : {};
    for (const [k, v] of Object.entries(obj)) {
      if (!/^[A-Za-z0-9_]{1,40}$/.test(k)) { e.push(`Bad text key "${k}".`); continue; }
      if (typeof v !== 'string' || v.length > 2000) { e.push(`Text "${k}" (${l}) must be up to 2000 characters.`); continue; }
      out[l][k] = v;
    }
  }
  return { texts: out, errors: e };
}
