'use strict';
// AusamaTech admin dashboard (no external libraries: fast, and nothing loaded from other websites).
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const TOPICS = { ai: 'AI', security: 'Security', it: 'Enterprise IT', cloud: 'Cloud', fintech: 'FinTech', ngo: 'NGOs and UN' };
const RANK = { viewer: 1, editor: 2, owner: 3 };
const SITE = 'https://www.ausamatech.com';
let ME = null, STORIES = null, VIEWS = {};

async function api(path, opts = {}) {
  const r = await fetch('/api/' + path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json', 'x-ausamatech': '1' } : { 'x-ausamatech': '1' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  let j = null;
  try { j = await r.json(); } catch {}
  if (r.status === 401) { location.reload(); throw new Error('Please sign in again.'); }
  if (!r.ok) throw new Error(j?.error || `Error ${r.status}`);
  return j;
}
const can = (role) => ME && RANK[ME.role] >= RANK[role];
function toast(msg, ms = 4500) { const d = document.createElement('div'); d.textContent = msg; $('#toast').append(d); setTimeout(() => d.remove(), ms); }
const fmt = (n) => (n ?? 0).toLocaleString('en-GB');
const when = (ts) => (ts ? new Date(ts).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' }) : '—');
const day = (d) => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const status = (s) => (s.hidden ? ['hidden', 'Hidden'] : s.at && Date.parse(s.at) > Date.now() ? ['sched', 'Scheduled ' + when(Date.parse(s.at))] : ['live', 'Live']);
const chg = (v) => (v === null || v === undefined ? '' : `<span class="chg ${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '▲' : '▼'} ${Math.abs(v)}%</span>`);

// ---------- Router ----------
const PAGES = { overview, stories, texts, analyticsPage, connections, users, activity };
const ALIAS = { analytics: 'analyticsPage' };
async function route() {
  const name = (location.hash.slice(1) || 'overview').split('/')[0];
  const fn = PAGES[ALIAS[name] || name] || overview;
  document.querySelectorAll('[data-nav]').forEach((a) => { if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const main = $('#main');
  main.innerHTML = '<p class="muted">Loading…</p>';
  try { await fn(main); } catch (e) { main.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  main.focus({ preventScroll: true });
}
addEventListener('hashchange', route);

(async function start() {
  try {
    ME = await api('me');
    $('#who').textContent = `${ME.email} · ${ME.role[0].toUpperCase() + ME.role.slice(1)}`;
    document.querySelectorAll('[data-role]').forEach((el) => { el.hidden = !can(el.dataset.role); });
    route();
  } catch (e) { $('#main').innerHTML = `<div class="err">${esc(e.message)}</div>`; $('#who').textContent = 'Not signed in'; }
})();

// ---------- Small charts (SVG) ----------
function lineChart(series, keys) {
  const W = 900, H = 240, P = 34, n = series.length;
  const max = Math.max(1, ...series.flatMap((r) => keys.map((k) => r[k.key])));
  const x = (i) => P + (n < 2 ? 0 : (i * (W - P * 2)) / (n - 1)), y = (v) => H - P - (v / max) * (H - P * 2);
  const grid = [0, 0.5, 1].map((f) => `<line x1="${P}" x2="${W - P}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="currentColor" opacity=".12"/><text x="${P - 6}" y="${y(max * f) + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity=".6">${Math.round(max * f)}</text>`).join('');
  const lines = keys.map((k) => `<polyline fill="none" stroke="${k.color}" stroke-width="2.5" stroke-linejoin="round" points="${series.map((r, i) => `${x(i)},${y(r[k.key])}`).join(' ')}"/>`).join('');
  const step = Math.max(1, Math.ceil(n / 8));
  const labels = series.map((r, i) => ((i % step === 0 && n - 1 - i >= step / 2) || i === n - 1 ? `<text x="${x(i)}" y="${H - 10}" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">${esc(day(r.day).replace(/ \d{4}$/, ''))}</text>` : '')).join('');
  const dots = series.map((r, i) => `<circle cx="${x(i)}" cy="${y(r[keys[0].key])}" r="9" fill="transparent"><title>${esc(day(r.day))}: ${keys.map((k) => `${k.label} ${r[k.key]}`).join(', ')}</title></circle>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(keys.map((k) => k.label).join(' and '))} per day">${grid}${lines}${labels}${dots}</svg><div class="legend">${keys.map((k) => `<span><svg width="14" height="4" aria-hidden="true"><rect width="14" height="4" rx="2" fill="${k.color}"/></svg> ${esc(k.label)}</span>`).join('')}</div></div>`;
}
// Inline style attributes are blocked by the page's security policy, so chart colours and bar widths use SVG attributes.
function bars(list, label = (r) => r.k, empty = 'No data yet.') {
  if (!list || !list.length) return `<p class="muted small">${empty}</p>`;
  const max = Math.max(...list.map((r) => r.n), 1), tot = list.reduce((a, r) => a + r.n, 0);
  return `<div class="bars">${list.map((r) => `<div class="bar"><span title="${esc(label(r))}">${esc(label(r) || '—')}</span><svg viewBox="0 0 100 10" preserveAspectRatio="none" height="10" aria-hidden="true"><rect width="${Math.max(2, (r.n / max) * 100)}" height="10" rx="5" fill="#3f8f92"/></svg><b title="${Math.round((r.n / tot) * 100)}%">${fmt(r.n)}</b></div>`).join('')}</div>`;
}

// ---------- Overview ----------
async function overview(main) {
  const [a, h, u, s] = await Promise.all([api('analytics?days=30'), api('health').catch(() => null), api('updates').catch((e) => ({ error: e.message })), loadStories().catch(() => [])]);
  const sched = s.filter((x) => status(x)[0] === 'sched').length, hid = s.filter((x) => x.hidden).length, noFb = s.filter((x) => !x.fb && !x.hidden).length;
  main.innerHTML = `
  <div class="head"><h1>Overview</h1><span class="muted small">Last 30 days · ${esc(day(a.from))} – ${esc(day(a.to))}</span></div>
  <div class="grid g4">
    <div class="card kpi"><span>Visits</span><b>${fmt(a.totals.visits)}</b>${chg(a.totals.visitsChange)}</div>
    <div class="card kpi"><span>Page views</span><b>${fmt(a.totals.views)}</b>${chg(a.totals.viewsChange)}</div>
    <div class="card kpi"><span>Story opens</span><b>${fmt(a.totals.storyOpens)}</b></div>
    <div class="card kpi"><span>Clicks to sources &amp; pages</span><b>${fmt(a.totals.sourceClicks)}</b></div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h2>What the numbers say</h2><ul class="find">${a.findings.map((f) => `<li class="${f.level}">${esc(f.text)}</li>`).join('')}</ul><p class="small"><a href="#analytics">Full analytics →</a></p></div>
    <div class="card"><h2>Website health</h2>${h ? h.checks.map((c) => `<div class="check"><span class="${c.ok ? 'ok' : 'no'}">${c.ok ? '✓' : '✗'}</span><span><b>${esc(c.name)}</b><br><span class="muted small">${esc(c.detail)}</span></span></div>`).join('') : '<p class="muted">Health check unavailable.</p>'}</div>
  </div>
  <div class="grid g2 mt">
    <div class="card"><h2>Stories</h2>
      <div class="kpis"><div class="kpi"><span>Live</span><b>${fmt(s.length - hid - sched)}</b></div><div class="kpi"><span>Scheduled</span><b>${fmt(sched)}</b></div><div class="kpi"><span>Hidden</span><b>${fmt(hid)}</b></div></div>
      <p class="small muted">${noFb} live stories have no Facebook link yet. The daily agent adds them after each post goes live.</p>
      <p class="row">${can('editor') ? '<a class="btn primary" href="#stories/new">New story</a>' : ''}<a class="btn" href="#stories">Manage stories</a></p></div>
    <div class="card"><h2>Recent website updates</h2>${u.error ? `<p class="err">${esc(u.error)}</p>` : `<table><tbody>${u.slice(0, 8).map((c) => `<tr><td>${esc(c.message)}<br><span class="muted small">${esc(c.by || '')} · ${esc(when(Date.parse(c.at)))}</span></td><td class="num">${c.publish ? `<span class="chip ${c.publish.state === 'success' ? 'live' : c.publish.state === 'pending' ? 'sched' : 'hidden'}">${c.publish.state === 'success' ? 'Published' : c.publish.state === 'pending' ? 'Publishing…' : 'Failed'}</span>` : ''}</td></tr>`).join('')}</tbody></table><p class="small muted">Each saved change is published to www.ausamatech.com automatically, usually within 1–2 minutes.</p>`}</div>
  </div>`;
}

// ---------- Stories ----------
async function loadStories(force) { if (!STORIES || force) STORIES = await api('stories'); return STORIES; }
async function stories(main) {
  const sub = location.hash.split('/')[1];
  const list = await loadStories(true);
  try { const a = await api('analytics?days=90'); VIEWS = Object.fromEntries(a.stories.map((r) => [r.k, r.n])); } catch {}
  main.innerHTML = `
  <div class="head"><h1>Stories <span class="muted small">(${list.length})</span></h1><div class="row">${can('editor') ? '<button class="primary" id="new">New story</button>' : ''}</div></div>
  <div class="card">
    <div class="row mb">
      <input id="f-q" type="search" placeholder="Search title, text, source or ID" aria-label="Search stories" class="w340">
      <select id="f-topic" aria-label="Topic" class="w180"><option value="">All topics</option>${Object.entries(TOPICS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
      <select id="f-st" aria-label="Status" class="w160"><option value="">Any status</option><option value="live">Live</option><option value="sched">Scheduled</option><option value="hidden">Hidden</option></select>
    </div>
    <div class="scroll"><table><thead><tr><th>Date</th><th>Story</th><th>Topic</th><th>Status</th><th class="num">Views (90 d)</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>
  </div>`;
  const draw = () => {
    const q = $('#f-q').value.trim().toLowerCase(), tp = $('#f-topic').value, st = $('#f-st').value;
    const hit = list.filter((s) => (!tp || s.topic === tp) && (!st || status(s)[0] === st) && (!q || [s.id, ...s.en, ...s.ar, ...s.src.flat(), ...(s.via || [])].join(' ').toLowerCase().includes(q)));
    $('#rows').innerHTML = hit.length ? hit.map((s) => { const [c, t] = status(s); return `<tr>
      <td class="small">${esc(day(s.date))}</td>
      <td><b>${esc(s.en[0])}</b><br><span class="small muted" dir="rtl">${esc(s.ar[0])}</span><br><span class="small muted">#${esc(s.id)} · ${s.src.length} source${s.src.length > 1 ? 's' : ''}${s.fb ? ' · Facebook ✓' : ''}</span></td>
      <td><span class="chip">${esc(TOPICS[s.topic] || s.topic)}</span></td><td><span class="chip ${c}">${esc(t)}</span></td>
      <td class="num">${fmt(VIEWS[s.id] || 0)}</td>
      <td class="num"><div class="row end">
        <button data-act="edit" data-id="${esc(s.id)}">${can('editor') ? 'Edit' : 'View'}</button>
        <a class="btn" href="${SITE}/#${encodeURIComponent(s.id)}" target="_blank" rel="noopener">Open</a>
        ${can('editor') ? `<button data-act="hide" data-id="${esc(s.id)}">${s.hidden ? 'Show' : 'Hide'}</button><button class="danger" data-act="del" data-id="${esc(s.id)}">Delete</button>` : ''}
      </div></td></tr>`; }).join('') : '<tr><td colspan="6" class="empty">No stories match.</td></tr>';
  };
  ['#f-q', '#f-topic', '#f-st'].forEach((s) => $(s).addEventListener('input', draw));
  draw();
  $('#new')?.addEventListener('click', () => editStory(null));
  $('#rows').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const s = list.find((x) => x.id === b.dataset.id); if (!s) return;
    if (b.dataset.act === 'edit') editStory(s);
    if (b.dataset.act === 'hide') {
      const next = { ...s, hidden: !s.hidden }; if (!next.hidden) delete next.hidden;
      if (!confirm(s.hidden ? `Show "${s.en[0]}" on the website again?` : `Hide "${s.en[0]}" from the website? You can show it again later.`)) return;
      b.disabled = true;
      try { await api('stories/' + encodeURIComponent(s.id), { method: 'PUT', body: next }); toast(s.hidden ? 'Story will show again within 1–2 minutes.' : 'Story will be hidden within 1–2 minutes.'); route(); } catch (err) { toast(err.message); b.disabled = false; }
    }
    if (b.dataset.act === 'del') {
      if (!confirm(`Delete "${s.en[0]}" permanently?\n\nIt disappears from the website. Its Facebook and LinkedIn posts are not deleted. To keep it but take it off the website, choose Hide instead.`)) return;
      b.disabled = true;
      try { await api('stories/' + encodeURIComponent(s.id), { method: 'DELETE' }); toast('Story deleted. The website updates within 1–2 minutes.'); route(); } catch (err) { toast(err.message); b.disabled = false; }
    }
  });
  if (sub === 'new' && can('editor')) editStory(null);
}

function slug(t) { return t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 6).join('-'); }
function istanbulLocal(iso) { if (!iso) return ''; const d = new Date(Date.parse(iso) + 3 * 3600e3); return d.toISOString().slice(0, 16); }

function editStory(s) {
  const isNew = !s, ro = !can('editor');
  s = s ? structuredClone(s) : { id: '', topic: 'security', date: new Date().toISOString().slice(0, 10), en: ['', '', ''], ar: ['', '', ''], src: [['', '']] };
  const dlg = $('#dlg');
  const part = (l, i, name, rows) => `<div class="field"><label for="${l}${i}">${name}</label>${rows ? `<textarea id="${l}${i}" ${l === 'ar' ? 'dir="rtl" lang="ar"' : ''} rows="${rows}" ${ro ? 'readonly' : ''}>${esc(s[l][i])}</textarea>` : `<input id="${l}${i}" ${l === 'ar' ? 'dir="rtl" lang="ar"' : ''} value="${esc(s[l][i])}" ${ro ? 'readonly' : ''}>`}</div>`;
  dlg.innerHTML = `<form method="dialog" id="sf">
    <div class="dlg-h"><h2 class="m0">${isNew ? 'New story' : ro ? 'Story' : 'Edit story'}</h2><button value="cancel" type="button" id="x" aria-label="Close">✕</button></div>
    <div class="dlg-b"><div id="ferr"></div>
      <div class="three">
        <div class="field"><label for="sid">ID (the link is ${SITE}/#ID)</label><input id="sid" value="${esc(s.id)}" ${isNew && !ro ? '' : 'readonly'} pattern="[A-Za-z0-9-]{2,80}" required></div>
        <div class="field"><label for="stopic">Topic</label><select id="stopic" ${ro ? 'disabled' : ''}>${Object.entries(TOPICS).map(([k, v]) => `<option value="${k}" ${k === s.topic ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
        <div class="field"><label for="sdate">Date</label><input id="sdate" type="date" value="${esc(s.date)}" ${ro ? 'readonly' : ''} required></div>
      </div>
      <div class="three">
        <div class="field"><label for="sat">Release time, Istanbul (optional)</label><input id="sat" type="datetime-local" value="${esc(istanbulLocal(s.at))}" ${ro ? 'readonly' : ''}></div>
        <div class="field"><label for="sfb">Facebook post link (optional)</label><input id="sfb" value="${esc(s.fb || '')}" placeholder="https://www.facebook.com/…" ${ro ? 'readonly' : ''}></div>
        <div class="field"><label><input type="checkbox" id="shid" ${s.hidden ? 'checked' : ''} ${ro ? 'disabled' : ''} class="cb"> Hidden from the website</label></div>
      </div>
      <div class="two">
        <div><h3>English</h3>${part('en', 0, 'Title')}${part('en', 1, 'Text', 5)}${part('en', 2, 'Takeaway', 3)}</div>
        <div dir="rtl"><h3>العربية</h3>${part('ar', 0, 'العنوان')}${part('ar', 1, 'النص', 5)}${part('ar', 2, 'الخلاصة', 3)}</div>
      </div>
      <h3>Original sources <span class="muted small">(at least one, https:// only)</span></h3><div id="srcs"></div>
      ${ro ? '' : '<p><button type="button" id="addsrc">+ Add source</button></p>'}
      <div class="two"><div class="field"><label for="vian">Also reported by (name, optional)</label><input id="vian" value="${esc(s.via?.[0] || '')}" ${ro ? 'readonly' : ''}></div><div class="field"><label for="viau">Link</label><input id="viau" value="${esc(s.via?.[1] || '')}" placeholder="https://…" ${ro ? 'readonly' : ''}></div></div>
      <h3>Preview</h3><div class="preview" id="pv"></div>
    </div>
    <div class="dlg-f"><button type="button" id="cancel">${ro ? 'Close' : 'Cancel'}</button>${ro ? '' : `<button class="primary" id="save" type="submit">${isNew ? 'Publish story' : 'Save changes'}</button>`}</div>
  </form>`;
  const srcRow = (x = ['', '']) => { const d = document.createElement('div'); d.className = 'srcrow'; d.innerHTML = `<input placeholder="Source name" aria-label="Source name" value="${esc(x[0])}" ${ro ? 'readonly' : ''}><input placeholder="https://…" aria-label="Source link" value="${esc(x[1])}" ${ro ? 'readonly' : ''}>${ro ? '<span></span>' : '<button type="button" aria-label="Remove source">✕</button>'}`; d.querySelector('button')?.addEventListener('click', () => { d.remove(); pv(); }); $('#srcs').append(d); };
  s.src.forEach(srcRow);
  $('#addsrc')?.addEventListener('click', () => srcRow());
  const read = () => {
    const at = $('#sat').value;
    const out = {
      id: $('#sid').value.trim(), topic: $('#stopic').value, date: $('#sdate').value,
      en: [0, 1, 2].map((i) => $('#en' + i).value.trim()), ar: [0, 1, 2].map((i) => $('#ar' + i).value.trim()),
      src: [...$('#srcs').children].map((r) => [r.children[0].value.trim(), r.children[1].value.trim()]).filter((x) => x[0] || x[1]),
    };
    if (at) out.at = at + ':00+03:00';
    if ($('#vian').value.trim() || $('#viau').value.trim()) out.via = [$('#vian').value.trim(), $('#viau').value.trim()];
    if ($('#sfb').value.trim()) out.fb = $('#sfb').value.trim();
    if ($('#shid').checked) out.hidden = true;
    return out;
  };
  const pv = () => { const x = read(); $('#pv').innerHTML = `<span class="chip">${esc(TOPICS[x.topic])} · ${esc(x.date ? day(x.date) : '')}</span><h4>${esc(x.en[0] || 'Title')}</h4><p>${esc(x.en[1])}</p><p class="muted">${esc(x.en[2])}</p><div dir="rtl"><h4>${esc(x.ar[0] || 'العنوان')}</h4><p>${esc(x.ar[1])}</p><p class="muted">${esc(x.ar[2])}</p></div><p class="small"><b>Original source:</b> ${x.src.map((r) => esc(r[0])).join(', ') || '—'}</p>`; };
  dlg.addEventListener('input', pv); pv();
  if (isNew) $('#en0').addEventListener('input', () => { if (!$('#sid').dataset.touched) $('#sid').value = slug($('#en0').value); });
  $('#sid').addEventListener('input', () => { $('#sid').dataset.touched = 1; });
  const close = () => { if (!ro && dlg.dataset.dirty && !confirm('Close without saving your changes?')) return; dlg.close(); };
  dlg.addEventListener('input', () => { dlg.dataset.dirty = 1; }, { once: true });
  $('#x').addEventListener('click', close); $('#cancel').addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => { if (!ro && dlg.dataset.dirty && !confirm('Close without saving your changes?')) e.preventDefault(); });
  $('#sf').addEventListener('submit', async (e) => {
    e.preventDefault(); if (ro) return;
    const body = read(), btn = $('#save');
    btn.disabled = true; btn.textContent = 'Saving…'; $('#ferr').innerHTML = '';
    try {
      if (isNew) await api('stories', { method: 'POST', body }); else await api('stories/' + encodeURIComponent(s.id), { method: 'PUT', body });
      delete dlg.dataset.dirty; dlg.close();
      toast(isNew ? 'Story saved. It appears on www.ausamatech.com within 1–2 minutes. Post it on Facebook and LinkedIn as usual.' : 'Changes saved. The website updates within 1–2 minutes.', 7000);
      location.hash = '#stories'; route();
    } catch (err) { $('#ferr').innerHTML = `<div class="err">${esc(err.message)}</div>`; btn.disabled = false; btn.textContent = isNew ? 'Publish story' : 'Save changes'; $('.dlg-b').scrollTop = 0; }
  });
  delete dlg.dataset.dirty;
  dlg.showModal();
}

// ---------- Site texts ----------
async function texts(main) {
  const { texts: t, defaults } = await api('texts');
  const keys = [...new Set([...Object.keys(defaults), ...Object.keys(t.en || {}), ...Object.keys(t.ar || {})])];
  const ro = !can('editor');
  main.innerHTML = `<div class="head"><h1>Site texts</h1><div class="row"><input id="tq" type="search" placeholder="Filter texts" aria-label="Filter texts" class="w260">${ro ? '' : '<button class="primary" id="tsave">Save texts</button>'}</div></div>
  <p class="muted small">The words on www.ausamatech.com outside the stories: header, menu, “How it works”, footer. Leave English empty to keep the wording built into the page (shown in grey).</p>
  <div class="card scroll"><table><thead><tr><th>Text</th><th>English</th><th>العربية</th></tr></thead><tbody>${keys.map((k) => `<tr data-k="${esc(k)}"><td class="small"><code>${esc(k)}</code></td>
    <td><textarea rows="2" data-l="en" placeholder="${esc(defaults[k] || '')}" ${ro ? 'readonly' : ''}>${esc(t.en?.[k] ?? '')}</textarea></td>
    <td><textarea rows="2" data-l="ar" dir="rtl" lang="ar" ${ro ? 'readonly' : ''}>${esc(t.ar?.[k] ?? '')}</textarea></td></tr>`).join('')}</tbody></table></div>`;
  $('#tq').addEventListener('input', () => { const q = $('#tq').value.toLowerCase(); main.querySelectorAll('tr[data-k]').forEach((r) => { r.hidden = q && !r.textContent.toLowerCase().includes(q) && ![...r.querySelectorAll('textarea')].some((x) => x.value.toLowerCase().includes(q) || x.placeholder.toLowerCase().includes(q)); }); });
  $('#tsave')?.addEventListener('click', async (e) => {
    const out = { en: {}, ar: {} };
    main.querySelectorAll('tr[data-k]').forEach((r) => r.querySelectorAll('textarea').forEach((x) => { if (x.value.trim()) out[x.dataset.l][r.dataset.k] = x.value.trim(); }));
    e.target.disabled = true;
    try { const r = await api('texts', { method: 'PUT', body: out }); toast(r.changed.length ? `Saved ${r.changed.length} change(s). The website updates within 1–2 minutes.` : 'Nothing changed.'); } catch (err) { toast(err.message, 8000); }
    e.target.disabled = false;
  });
}

// ---------- Analytics ----------
async function analyticsPage(main) {
  const days = +(location.hash.split('/')[1] || 30);
  const [a, list] = await Promise.all([api('analytics?days=' + days), loadStories().catch(() => [])]);
  const title = Object.fromEntries(list.map((s) => [s.id, s.en[0]]));
  const sp = a.speed, rate = (v, g, p) => (v === null ? '—' : v <= g ? '<span class="chip live">Good</span>' : v <= p ? '<span class="chip sched">Needs work</span>' : '<span class="chip hidden">Poor</span>');
  main.innerHTML = `<div class="head"><h1>Analytics</h1><div class="row">${[7, 30, 90, 365].map((d) => `<a class="btn ${d === days ? 'primary' : ''}" href="#analytics/${d}">${d === 365 ? '12 months' : d + ' days'}</a>`).join('')}</div></div>
  <p class="muted small">Cookie-free statistics for www.ausamatech.com: no cookies, no IP addresses stored, nothing shared with other companies. A “visit” is one person on one day.</p>
  <div class="grid g4">
    <div class="card kpi"><span>Visits</span><b>${fmt(a.totals.visits)}</b>${chg(a.totals.visitsChange)}</div>
    <div class="card kpi"><span>Page views</span><b>${fmt(a.totals.views)}</b>${chg(a.totals.viewsChange)}</div>
    <div class="card kpi"><span>Story opens</span><b>${fmt(a.totals.storyOpens)}</b></div>
    <div class="card kpi"><span>Clicks to sources &amp; pages</span><b>${fmt(a.totals.sourceClicks)}</b></div>
  </div>
  <div class="card mt"><h2>Visits and page views per day</h2>${lineChart(a.series, [{ key: 'visitors', label: 'Visits', color: '#0b5d63' }, { key: 'views', label: 'Page views', color: '#8ccbc8' }])}</div>
  <div class="grid g2 mt">
    <div class="card"><h2>Findings</h2><ul class="find">${a.findings.map((f) => `<li class="${f.level}">${esc(f.text)}</li>`).join('')}</ul></div>
    <div class="card"><h2>Where visitors come from</h2>${bars(a.sources)}</div>
    <div class="card"><h2>Most-read stories</h2>${bars(a.stories, (r) => title[r.k] || '#' + r.k, 'No story opens yet.')}</div>
    <div class="card"><h2>Stories with most source clicks</h2>${bars(a.clicks, (r) => title[r.k] || '#' + r.k, 'No clicks yet.')}</div>
    <div class="card"><h2>Links clicked</h2>${bars(a.targets, (r) => r.k, 'No clicks yet.')}</div>
    <div class="card"><h2>Countries</h2>${bars(a.countries, (r) => r.k || 'Unknown')}</div>
    <div class="card"><h2>Devices</h2>${bars(a.devices)}<h3 class="mt">Language read</h3>${bars(a.langs, (r) => (r.k === 'ar' ? 'Arabic' : 'English'))}</div>
    <div class="card"><h2>Browsers and systems</h2>${bars(a.browsers)}<h3 class="mt">Operating systems</h3>${bars(a.oses)}</div>
  </div>
  <div class="card mt"><h2>Page speed (real visitors, 75th percentile)</h2>
    <table><thead><tr><th>Measure</th><th class="num">Value</th><th>Rating</th><th>Google target</th></tr></thead><tbody>
    <tr><td>Loading (LCP)</td><td class="num">${sp.lcp === null ? '—' : (sp.lcp / 1000).toFixed(2) + ' s'}</td><td>${rate(sp.lcp, 2500, 4000)}</td><td class="small muted">under 2.5 s</td></tr>
    <tr><td>Loading on phones (LCP)</td><td class="num">${sp.mobileLcp === null ? '—' : (sp.mobileLcp / 1000).toFixed(2) + ' s'}</td><td>${rate(sp.mobileLcp, 2500, 4000)}</td><td class="small muted">under 2.5 s</td></tr>
    <tr><td>Response to taps (INP)</td><td class="num">${sp.inp === null ? '—' : sp.inp + ' ms'}</td><td>${rate(sp.inp, 200, 500)}</td><td class="small muted">under 200 ms</td></tr>
    <tr><td>Layout stability (CLS)</td><td class="num">${sp.cls ?? '—'}</td><td>${rate(sp.cls, 0.1, 0.25)}</td><td class="small muted">under 0.1</td></tr>
    <tr><td>Server response (TTFB)</td><td class="num">${sp.ttfb === null ? '—' : sp.ttfb + ' ms'}</td><td>${rate(sp.ttfb, 800, 1800)}</td><td class="small muted">under 0.8 s</td></tr>
    </tbody></table><p class="small muted">${fmt(sp.samples)} measurements.</p></div>`;
}

// ---------- Facebook & LinkedIn ----------
async function connections(main) {
  const list = await loadStories().catch(() => []);
  const live = list.filter((s) => !s.hidden), withFb = live.filter((s) => s.fb).length;
  main.innerHTML = `<div class="head"><h1>Facebook &amp; LinkedIn</h1></div>
  <div class="grid g3">
    <div class="card"><h2>Facebook Page</h2><p><a href="https://www.facebook.com/ausamatech" target="_blank" rel="noopener">facebook.com/ausamatech</a></p><p class="small muted">Posts: Arabic first, then English, with the link to the story on www.ausamatech.com and the follow block.</p><p><b>${withFb}</b> of ${live.length} live stories link to their Facebook post.</p><p><a class="btn" href="https://business.facebook.com/latest/content_calendar?asset_id=1632711836588223" target="_blank" rel="noopener">Open Meta Business Suite</a></p></div>
    <div class="card"><h2>LinkedIn page</h2><p><a href="https://www.linkedin.com/company/ausamatech" target="_blank" rel="noopener">linkedin.com/company/ausamatech</a></p><p class="small muted">Posts: English first, then Arabic, with the story link and the follow block.</p><p><a class="btn" href="https://www.linkedin.com/company/145681225/admin/page-posts/published/" target="_blank" rel="noopener">Open LinkedIn page admin</a></p></div>
    <div class="card"><h2>Daily agent</h2><p class="small">The AusamaTech agent keeps working as before: it collects news from the 100 trusted sources, sends you drafts for approval, and after your approval publishes each story here, then schedules it on Facebook and LinkedIn.</p><p class="small muted">Stories the agent publishes appear in <a href="#stories">Stories</a> and in the <a href="#activity">activity log</a> through the website updates.</p></div>
  </div>`;
}

// ---------- Users ----------
async function users(main) {
  if (!can('owner')) { main.innerHTML = '<div class="err">Only the owner can manage users.</div>'; return; }
  const d = await api('users');
  main.innerHTML = `<div class="head"><h1>Users</h1></div>
  <div class="grid g2">
    <div class="card"><h2>People with access</h2><table><thead><tr><th>E-mail</th><th>Role</th><th>Last seen</th><th></th></tr></thead><tbody>${d.users.map((u) => `<tr><td>${esc(u.email)}${u.email === ME.email ? ' <span class="chip">You</span>' : ''}</td><td><select data-role-of="${esc(u.email)}" aria-label="Role for ${esc(u.email)}" ${u.email === ME.email ? 'disabled' : ''}>${['owner', 'editor', 'viewer'].map((r) => `<option value="${r}" ${r === u.role ? 'selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select></td><td class="small">${esc(when(u.last_seen))}</td><td>${u.email === ME.email ? '' : `<button class="danger" data-rm="${esc(u.email)}">Remove</button>`}</td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h2>Add a person</h2>
      <form id="uf"><div class="field"><label for="ue">E-mail</label><input id="ue" type="email" required autocomplete="off"></div>
      <div class="field"><label for="ur">Role</label><select id="ur"><option value="editor">Editor — add and edit stories and texts</option><option value="viewer">Viewer — see content and analytics only</option><option value="owner">Owner — everything, including users</option></select></div>
      <button class="primary" type="submit">Add person</button></form>
      <h3 class="mt">How their sign-in works</h3>
      <ol class="small"><li>They open admin.ausamatech.com and enter their e-mail; Cloudflare sends them a one-time code.</li><li>The first time, they set up MFA: an authenticator app (Google or Microsoft Authenticator), a security key, or Face ID / Windows Hello${d.mfaLink ? ` at <a href="${esc(d.mfaLink)}" target="_blank" rel="noopener">${esc(d.mfaLink.replace('https://', ''))}</a>` : ''}.</li><li>After that, every sign-in needs the code and their MFA.</li></ol>
      ${d.syncReady ? '' : '<p class="err small">The Cloudflare access key is not set yet, so new people are saved here but not yet allowed through the sign-in page.</p>'}
    </div>
  </div>`;
  $('#uf').addEventListener('submit', async (e) => { e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true; try { const r = await api('users', { method: 'POST', body: { email: $('#ue').value, role: $('#ur').value } }); toast(r.synced ? 'Added. They can sign in now and will be asked to set up MFA.' : 'Added here. ' + (r.reason || ''), 8000); route(); } catch (err) { toast(err.message, 8000); b.disabled = false; } });
  main.querySelectorAll('[data-role-of]').forEach((s) => s.addEventListener('change', async () => { try { await api('users/' + encodeURIComponent(s.dataset.roleOf), { method: 'PUT', body: { role: s.value } }); toast('Role changed.'); } catch (err) { toast(err.message); route(); } }));
  main.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => { if (!confirm(`Remove ${b.dataset.rm}? They will no longer be able to sign in.`)) return; try { await api('users/' + encodeURIComponent(b.dataset.rm), { method: 'DELETE' }); toast('Removed.'); route(); } catch (err) { toast(err.message, 8000); } }));
}

// ---------- Activity ----------
async function activity(main) {
  const [rows, u] = await Promise.all([api('activity'), api('updates').catch(() => [])]);
  main.innerHTML = `<div class="head"><h1>Activity log</h1></div><div class="grid g2">
  <div class="card"><h2>Dashboard actions</h2>${rows.length ? `<table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="small">${esc(when(r.ts))}</td><td class="small">${esc(r.email)}</td><td><b>${esc(r.action)}</b><br><span class="small muted">${esc(r.detail)}</span></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No dashboard actions yet.</p>'}</div>
  <div class="card"><h2>All website updates</h2><p class="small muted">Includes the daily agent's updates.</p>${Array.isArray(u) ? `<table><tbody>${u.map((c) => `<tr><td>${esc(c.message)}<br><span class="small muted">${esc(c.by || '')} · ${esc(when(Date.parse(c.at)))} · ${esc(c.sha)}</span></td></tr>`).join('')}</tbody></table>` : ''}</div></div>`;
}
