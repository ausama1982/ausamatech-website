// Verifies the Cloudflare Access login token on every request (never trust the e-mail header alone).
import { HttpError } from './github.js';

let certs = { at: 0, keys: [] };

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function keysFor(team) {
  if (Date.now() - certs.at < 3600_000 && certs.keys.length) return certs.keys;
  const r = await fetch(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`);
  if (!r.ok) throw new HttpError(503, 'Could not reach Cloudflare Access to check the login.');
  const j = await r.json();
  certs = { at: Date.now(), keys: j.keys || [] };
  return certs.keys;
}

export async function accessEmail(request, env) {
  const url = new URL(request.url);
  // Local testing only: never active on the real address.
  if (env.DEV_EMAIL && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return env.DEV_EMAIL.toLowerCase();
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) throw new HttpError(503, 'The dashboard login is not configured yet (ACCESS_TEAM / ACCESS_AUD).');
  const jwt = request.headers.get('cf-access-jwt-assertion') || '';
  const [h, p, sig] = jwt.split('.');
  if (!h || !p || !sig) throw new HttpError(401, 'Please sign in.');
  const header = JSON.parse(new TextDecoder().decode(b64url(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64url(p)));
  const jwk = (await keysFor(env.ACCESS_TEAM)).find((k) => k.kid === header.kid);
  if (!jwk || header.alg !== 'RS256') throw new HttpError(401, 'Login token not recognised. Please sign in again.');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  const now = Date.now() / 1000;
  if (!ok || !aud.includes(env.ACCESS_AUD) || payload.iss !== `https://${env.ACCESS_TEAM}.cloudflareaccess.com` || !(payload.exp > now) || (payload.nbf && payload.nbf > now + 60)) {
    throw new HttpError(401, 'Your login has expired. Please sign in again.');
  }
  if (!payload.email) throw new HttpError(401, 'Your login has no e-mail address.');
  return String(payload.email).toLowerCase();
}

// Keeps the e-mail list of the Access policy in step with the dashboard's users.
// Needs secret CF_API_TOKEN (Access: Apps and Policies — Edit) and vars CF_ACCOUNT_ID, ACCESS_POLICY_ID.
export async function syncAccessPolicy(env, emails) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID || !env.ACCESS_POLICY_ID) return { synced: false, reason: 'Cloudflare access key not set, so the sign-in list was not changed.' };
  const base = `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/access/policies/${env.ACCESS_POLICY_ID}`;
  const headers = { authorization: `Bearer ${env.CF_API_TOKEN}`, 'content-type': 'application/json' };
  const g = await fetch(base, { headers });
  const gj = await g.json();
  if (!g.ok || !gj.success) throw new HttpError(502, 'Cloudflare refused to read the sign-in policy: ' + (gj.errors?.[0]?.message || g.status));
  const pol = gj.result;
  const others = (pol.include || []).filter((r) => !r.email);
  const body = { ...pol, include: [...others, ...emails.map((email) => ({ email: { email } }))] };
  for (const k of ['id', 'created_at', 'updated_at', 'app_count', 'reusable', 'uid']) delete body[k];
  const u = await fetch(base, { method: 'PUT', headers, body: JSON.stringify(body) });
  const uj = await u.json();
  if (!u.ok || !uj.success) throw new HttpError(502, 'Cloudflare refused to update the sign-in policy: ' + (uj.errors?.[0]?.message || u.status));
  return { synced: true };
}
