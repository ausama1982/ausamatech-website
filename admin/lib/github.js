// Minimal GitHub contents API client. The token (secret GITHUB_TOKEN) is a fine-grained token
// limited to the ausamatech-website repository: Contents read/write, Commit statuses read.
const API = 'https://api.github.com';

const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
const b64encode = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

export class GitHub {
  constructor(env) {
    if (!env.GITHUB_TOKEN) throw new HttpError(503, 'The dashboard is not connected to GitHub yet (GITHUB_TOKEN is missing).');
    this.token = env.GITHUB_TOKEN;
    this.repo = env.GITHUB_REPO || 'ausama1982/ausamatech-website';
    this.branch = env.GITHUB_BRANCH || 'main';
    this.api = env.GITHUB_API || API; // tests only
  }
  async call(method, path, body) {
    const r = await fetch(this.api + path, {
      method,
      headers: { authorization: `Bearer ${this.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'ausamatech-admin', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 409 || r.status === 422) throw new HttpError(409, 'Someone else changed this file at the same moment. Reload and try again.');
    if (r.status === 401 || r.status === 403) throw new HttpError(502, 'GitHub refused the dashboard\u2019s access key. It may have expired: create a new one and save it in Cloudflare.');
    if (!r.ok) throw new HttpError(502, `GitHub error ${r.status}.`);
    return r.status === 204 ? null : r.json();
  }
  async read(path) {
    const j = await this.call('GET', `/repos/${this.repo}/contents/${encodeURI(path)}?ref=${this.branch}`);
    return { text: b64decode(j.content), sha: j.sha };
  }
  async readJSON(path) { const f = await this.read(path); return { data: JSON.parse(f.text), sha: f.sha }; }
  async list(path) {
    try { return await this.call('GET', `/repos/${this.repo}/contents/${encodeURI(path)}?ref=${this.branch}`); }
    catch (e) { if (e.status === 502 && /404/.test(e.message)) return []; throw e; }
  }
  write(path, text, sha, message) {
    return this.call('PUT', `/repos/${this.repo}/contents/${encodeURI(path)}`, {
      message, content: b64encode(text), branch: this.branch, ...(sha ? { sha } : {}),
      committer: { name: 'AusamaTech dashboard', email: 'ausama1982@users.noreply.github.com' },
    });
  }
  remove(path, sha, message) {
    return this.call('DELETE', `/repos/${this.repo}/contents/${encodeURI(path)}`, { message, sha, branch: this.branch, committer: { name: 'AusamaTech dashboard', email: 'ausama1982@users.noreply.github.com' } });
  }
  commits(n = 15) { return this.call('GET', `/repos/${this.repo}/commits?sha=${this.branch}&per_page=${n}`); }
  async status(sha) {
    try {
      const s = await this.call('GET', `/repos/${this.repo}/commits/${sha}/status`);
      const pages = (s.statuses || []).find((x) => /cloudflare|pages/i.test(x.context)) || s.statuses?.[0];
      return pages ? { state: pages.state, url: pages.target_url, description: pages.description } : null;
    } catch { return null; }
  }
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
