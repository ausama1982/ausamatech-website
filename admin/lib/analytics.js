// Turns the cookie-free visit events into the dashboard's analytics and plain-language findings.
const dayStr = (d) => d.toISOString().slice(0, 10);

export function sourceOf(host) {
  const h = (host || '').toLowerCase();
  if (!h) return 'Direct or app';
  if (/(^|\.)ausamatech\.com$|pages\.dev$/.test(h)) return 'Internal';
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com|instagram\.com)$/.test(h)) return 'Facebook';
  if (/(^|\.)(linkedin\.com|lnkd\.in)$/.test(h)) return 'LinkedIn';
  if (/(^|\.)google\.[a-z.]+$/.test(h)) return 'Google';
  if (/(^|\.)(bing\.com|duckduckgo\.com|yandex\.[a-z]+|yahoo\.com|ecosia\.org|baidu\.com)$/.test(h)) return 'Other search';
  if (/(^|\.)(t\.co|x\.com|twitter\.com)$/.test(h)) return 'X (Twitter)';
  if (/(^|\.)(whatsapp\.com|wa\.me|t\.me|telegram\.org)$/.test(h)) return 'WhatsApp / Telegram';
  return h;
}

const p75 = (arr) => {
  const a = arr.filter((x) => x !== null && x !== undefined).sort((x, y) => x - y);
  return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * 0.75))] : null;
};
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

export async function analytics(DB, days) {
  const now = new Date();
  const from = new Date(now.getTime() - (days - 1) * 864e5);
  const prevFrom = new Date(from.getTime() - days * 864e5);
  const f = dayStr(from), pf = dayStr(prevFrom), t = dayStr(now);

  const q = (sql, ...b) => DB.prepare(sql).bind(...b).all().then((r) => r.results || []);
  const [daily, prev, refs, countries, devices, browsers, oses, langs, stories, clicks, targets, vitals] = await Promise.all([
    q("SELECT day, SUM(type='view') views, COUNT(DISTINCT CASE WHEN type='view' THEN visitor END) visitors FROM events WHERE day>=? GROUP BY day ORDER BY day", f),
    q("SELECT COUNT(*) views, COUNT(DISTINCT day||visitor) visits FROM events WHERE type='view' AND day>=? AND day<?", pf, f),
    q("SELECT ref, COUNT(*) n FROM events WHERE type='view' AND day>=? GROUP BY ref", f),
    q("SELECT country k, COUNT(DISTINCT day||visitor) n FROM events WHERE type='view' AND day>=? GROUP BY country ORDER BY n DESC LIMIT 12", f),
    q("SELECT device k, COUNT(DISTINCT day||visitor) n FROM events WHERE type='view' AND day>=? GROUP BY device ORDER BY n DESC", f),
    q("SELECT browser k, COUNT(DISTINCT day||visitor) n FROM events WHERE type='view' AND day>=? GROUP BY browser ORDER BY n DESC LIMIT 8", f),
    q("SELECT os k, COUNT(DISTINCT day||visitor) n FROM events WHERE type='view' AND day>=? GROUP BY os ORDER BY n DESC LIMIT 8", f),
    q("SELECT lang k, COUNT(*) n FROM events WHERE type IN ('view','story','click') AND day>=? GROUP BY lang ORDER BY n DESC", f),
    q("SELECT story k, COUNT(*) n FROM events WHERE type IN ('view','story') AND story<>'' AND day>=? GROUP BY story ORDER BY n DESC LIMIT 15", f),
    q("SELECT story k, COUNT(*) n FROM events WHERE type='click' AND story<>'' AND day>=? GROUP BY story ORDER BY n DESC LIMIT 15", f),
    q("SELECT target k, COUNT(*) n FROM events WHERE type='click' AND day>=? GROUP BY target ORDER BY n DESC LIMIT 12", f),
    q("SELECT lcp, cls, inp, ttfb, device FROM events WHERE type='vitals' AND day>=? ORDER BY ts DESC LIMIT 5000", f),
  ]);

  const series = [];
  const byDay = Object.fromEntries(daily.map((r) => [r.day, r]));
  for (let d = new Date(from); dayStr(d) <= t; d = new Date(d.getTime() + 864e5)) {
    const r = byDay[dayStr(d)] || {};
    series.push({ day: dayStr(d), views: r.views || 0, visitors: r.visitors || 0 });
  }
  const views = series.reduce((a, r) => a + r.views, 0);
  const visits = series.reduce((a, r) => a + r.visitors, 0);

  const srcMap = {};
  for (const r of refs) { const s = sourceOf(r.ref); if (s !== 'Internal') srcMap[s] = (srcMap[s] || 0) + r.n; }
  const sources = Object.entries(srcMap).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n).slice(0, 10);

  const speed = {
    samples: vitals.length,
    lcp: p75(vitals.map((v) => v.lcp)),
    inp: p75(vitals.map((v) => v.inp)),
    cls: p75(vitals.map((v) => v.cls)),
    ttfb: p75(vitals.map((v) => v.ttfb)),
    mobileLcp: p75(vitals.filter((v) => v.device === 'Mobile').map((v) => v.lcp)),
  };

  return {
    days, from: f, to: t,
    totals: { views, visits, storyOpens: stories.reduce((a, r) => a + r.n, 0), sourceClicks: clicks.reduce((a, r) => a + r.n, 0), viewsChange: pct(views, prev[0]?.views || 0), visitsChange: pct(visits, prev[0]?.visits || 0) },
    series, sources, countries, devices, browsers, oses, langs, stories, clicks, targets, speed,
    findings: findings({ views, visits, prev: prev[0] || {}, sources, devices, langs, speed, countries, days }),
  };
}

function findings({ views, visits, prev, sources, devices, langs, speed, countries, days }) {
  const out = [];
  const share = (list, name) => { const tot = list.reduce((a, r) => a + r.n, 0); const x = list.find((r) => r.k === name); return tot && x ? Math.round((x.n / tot) * 100) : 0; };
  if (!views) {
    out.push({ level: 'info', text: `No visits recorded in the last ${days} days yet. Statistics start from the day the dashboard went live.` });
    return out;
  }
  const ch = pct(visits, prev.visits || 0);
  if (ch !== null) out.push({ level: ch >= 0 ? 'good' : 'warn', text: `Visits are ${ch >= 0 ? 'up' : 'down'} ${Math.abs(ch)}% compared with the previous ${days} days (${visits} vs ${prev.visits || 0}).` });
  if (sources[0]) {
    const tot = sources.reduce((a, r) => a + r.n, 0);
    out.push({ level: 'info', text: `${sources[0].k} brings the most visitors: ${Math.round((sources[0].n / tot) * 100)}% of arrivals.` });
    const fb = share(sources, 'Facebook'), li = share(sources, 'LinkedIn');
    if (fb || li) out.push({ level: 'info', text: `Social traffic: Facebook ${fb}%, LinkedIn ${li}% of arrivals.` + (li < fb / 3 ? ' LinkedIn posts bring fewer readers; a short question at the start of each LinkedIn post can help.' : '') });
    if (share(sources, 'Google') < 5) out.push({ level: 'warn', text: 'Search engines bring under 5% of visitors. Adding the site to Google Search Console would help people find older stories.' });
  }
  const mob = share(devices, 'Mobile');
  if (mob) out.push({ level: 'info', text: `${mob}% of visitors read on a phone.` });
  const ar = share(langs, 'ar');
  if (ar) out.push({ level: 'info', text: `${ar}% of reading happens in Arabic.` });
  if (countries[0] && countries[0].k) out.push({ level: 'info', text: `Top country: ${countries[0].k} (${countries[0].n} visits).` });
  if (speed.samples >= 5) {
    const l = speed.lcp, i = speed.inp, c = speed.cls;
    const rate = (v, good, poor) => (v === null ? null : v <= good ? 'good' : v <= poor ? 'needs improvement' : 'poor');
    out.push({ level: rate(l, 2500, 4000) === 'good' ? 'good' : 'warn', text: `Loading speed (LCP, 75% of visits): ${(l / 1000).toFixed(1)} s — ${rate(l, 2500, 4000)} (Google's target is under 2.5 s).` });
    if (i !== null) out.push({ level: rate(i, 200, 500) === 'good' ? 'good' : 'warn', text: `Response to taps and clicks (INP): ${i} ms — ${rate(i, 200, 500)} (target under 200 ms).` });
    if (c !== null) out.push({ level: rate(c, 0.1, 0.25) === 'good' ? 'good' : 'warn', text: `Layout stability (CLS): ${c} — ${rate(c, 0.1, 0.25)} (target under 0.1).` });
  }
  return out;
}

export async function siteHealth() {
  const checks = [];
  let ms = null, status = null, headers = new Headers();
  try {
    const t0 = Date.now();
    const r = await fetch('https://www.ausamatech.com/', { headers: { 'user-agent': 'ausamatech-admin-healthcheck' }, cf: { cacheTtl: 0 } });
    ms = Date.now() - t0; status = r.status; headers = r.headers;
    const body = await r.text();
    checks.push({ name: 'Website responds', ok: r.ok, detail: `HTTP ${r.status} in ${ms} ms` });
    checks.push({ name: 'Page size', ok: body.length < 250000, detail: `${Math.round(body.length / 1024)} KB (kept small by moving older stories to the archive)` });
  } catch (e) {
    checks.push({ name: 'Website responds', ok: false, detail: 'Could not reach www.ausamatech.com' });
  }
  const need = [
    ['strict-transport-security', 'HTTPS enforced (HSTS)'],
    ['content-security-policy', 'Content Security Policy'],
    ['x-frame-options', 'Cannot be framed by other sites'],
    ['x-content-type-options', 'No MIME sniffing'],
    ['referrer-policy', 'Referrer policy'],
    ['permissions-policy', 'Camera, microphone and location blocked'],
  ];
  for (const [h, name] of need) checks.push({ name, ok: headers.has(h), detail: headers.get(h) ? 'On' : 'Missing' });
  try {
    const r = await fetch('http://ausamatech.com/', { redirect: 'manual' });
    const loc = r.headers.get('location') || '';
    checks.push({ name: 'ausamatech.com sends visitors to https://www.ausamatech.com', ok: r.status >= 300 && r.status < 400 && loc.startsWith('https://www.ausamatech.com'), detail: `${r.status} → ${loc || 'no redirect'}` });
  } catch {}
  return { ms, status, checks };
}
