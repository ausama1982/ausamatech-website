// Receives the cookie-free visit statistics sent by www.ausamatech.com and stores them in D1 (binding DB).
// No cookies, no IP addresses stored: the visitor is a daily hash that cannot be turned back into an IP.
const SCHEMA = `CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, type TEXT NOT NULL, story TEXT, ref TEXT, lang TEXT, country TEXT, device TEXT, browser TEXT, os TEXT, visitor TEXT, lcp INTEGER, cls REAL, inp INTEGER, ttfb INTEGER, target TEXT);
CREATE INDEX IF NOT EXISTS ev_day ON events(day, type);
CREATE INDEX IF NOT EXISTS ev_story ON events(story);`;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|facebot|linkedin|preview|headless|lighthouse|python|curl|wget|httpclient|monitor/i;

export async function onRequestPost({ request, env }) {
  const done = new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  try {
    if (!env.DB) return done;
    if ((+request.headers.get('content-length') || 0) > 2048) return done;
    const ua = request.headers.get('user-agent') || '';
    if (!ua || BOT.test(ua)) return done;
    const origin = request.headers.get('origin');
    if (origin && origin !== env.TEST_ORIGIN && !/^https:\/\/(www\.ausamatech\.com|[a-z0-9-]+\.ausamatech-website\.pages\.dev|ausamatech-website\.pages\.dev)$/.test(origin)) return done;
    const d = await request.json();
    const type = ['view', 'story', 'click', 'vitals'].includes(d.t) ? d.t : null;
    if (!type) return done;
    const str = (x, n) => (typeof x === 'string' ? x.slice(0, n).replace(/[^A-Za-z0-9.\-_]/g, '') : '');
    const num = (x, max) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? x : null);
    const now = new Date(), day = now.toISOString().slice(0, 10);
    const ip = request.headers.get('cf-connecting-ip') || '';
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode((env.SALT || 'ausamatech') + day + ip + ua));
    const visitor = [...new Uint8Array(hash).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const device = /ipad|tablet/i.test(ua) ? 'Tablet' : /mobi|android|iphone/i.test(ua) ? 'Mobile' : 'Desktop';
    const browser = /edg\//i.test(ua) ? 'Edge' : /opr\/|opera/i.test(ua) ? 'Opera' : /samsungbrowser/i.test(ua) ? 'Samsung Internet' : /fban|fbav|instagram/i.test(ua) ? 'Facebook app' : /chrome|crios/i.test(ua) ? 'Chrome' : /firefox|fxios/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : 'Other';
    const os = /windows/i.test(ua) ? 'Windows' : /android/i.test(ua) ? 'Android' : /iphone|ipad|ipod/i.test(ua) ? 'iOS' : /mac os/i.test(ua) ? 'macOS' : /linux/i.test(ua) ? 'Linux' : 'Other';
    const row = [now.getTime(), day, type, str(d.id, 80), str(d.ref, 100), d.lang === 'ar' ? 'ar' : 'en', (request.cf && request.cf.country) || '', device, browser, os, visitor, num(d.lcp, 60000), num(d.cls, 10), num(d.inp, 60000), num(d.ttfb, 60000), str(d.to, 100)];
    const insert = () => env.DB.prepare('INSERT INTO events (ts,day,type,story,ref,lang,country,device,browser,os,visitor,lcp,cls,inp,ttfb,target) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...row).run();
    try { await insert(); } catch (e) { if (!/no such table/i.test(String(e))) throw e; await env.DB.exec(SCHEMA); await insert(); }
  } catch {}
  return done;
}
export const onRequest = () => new Response('Method not allowed', { status: 405 });
