// Telefonskærmen: serverliste, filtre, søgning, kort, detaljeark, tilføj, start/stop/slet og åbn udefra.
// Bruger window.api fra app.js, ligesom pc-udgaven. Opgave 4 og 5 bygger videre på
// openSheet/closeSheet, toast, state og poll herunder.
/* global I18N */
import { openEditor, openSettings } from './mobile-servers.js';
import { FILTERS, STATUS, esc, nf, fmtSize, fmtSpeed, fmtEta, fmtCount, pct } from './format.js';
import { notifyDone } from './notify.js';

const POLL_MS = 3000;
const api = window.api;
const $ = (s) => document.querySelector(s);
const tr = (k, v) => I18N.t(k, v);
const plain = (k) => I18N.plain(tr(k));

export const state = { info: null, servers: [], current: null, torrents: [], filter: 'all', query: '', conn: 'ok', error: '' };

// ---------- Ark (kun ét ad gangen; tilbage-knappen lukker det) ----------
let cur = null; // { resolve }
let wantPush = false; // åbnet mens en back var undervejs: historikken skubbes, når popstate er kommet
let backs = 0; // history.back() fra closeSheet, hvis popstate endnu ikke er kommet
export function openSheet(el) {
  if (cur) cur.resolve(); // et nyt ark erstatter det gamle uden ny historik
  else if (backs) wantPush = true;
  else history.pushState({ sheet: 1 }, '');
  el.classList.add('panel');
  $('#sheet').replaceChildren(el);
  $('#sheet').hidden = false;
  return new Promise((resolve) => { cur = { resolve }; });
}
export function closeSheet(value) {
  if (!cur) return;
  const c = cur;
  cur = null;
  $('#sheet').hidden = true;
  $('#sheet').replaceChildren();
  state.det = null;
  c.resolve(value);
  if (wantPush) wantPush = false;
  else if (history.state?.sheet) { backs++; history.back(); } // popstate er asynkron: tæl den, så den ikke lukker et nyt ark
}
addEventListener('popstate', () => {
  if (!backs) return closeSheet();
  if (--backs === 0 && wantPush) { wantPush = false; history.pushState({ sheet: 1 }, ''); }
});
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });

// ms = 0: beskeden bliver, til den fjernes (el.remove())
export function toast(text, kind = '', ms = 4000) {
  const el = Object.assign(document.createElement('div'), { className: 'toast ' + kind, textContent: text });
  $('#toasts').append(el);
  if (ms) setTimeout(() => el.remove(), ms);
  return el;
}

// ---------- Visning ----------
const stLabel = (t) => plain(STATUS[t.status] || 'StStopped');
const barClass = (t) => (t.message ? 'bad' : t.complete ? 'ok' : t.stopped ? 'idle' : '');
const bar = (p, cls) => `<div class="prog"><div class="m-bar"><i class="${cls}" style="width:${Math.min(100, Math.max(0, p)).toFixed(1)}%"></i></div><span>${pct(p)}</span></div>`;
const setHtml = (el, html) => { if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; } };

function visible() {
  const f = FILTERS.find((x) => x[0] === state.filter) || FILTERS[0];
  const q = state.query.trim().toLowerCase();
  return state.torrents.filter((t) => f[2](t) && (!q || t.name.toLowerCase().includes(q)));
}

function renderTabs() {
  setHtml($('#tabs'), FILTERS.map(([k, key, fn]) =>
    `<button data-f="${k}" class="${k === state.filter ? 'on' : ''}">${esc(plain(key))}<span class="n">${state.torrents.filter(fn).length}</span></button>`).join(''));
}

function renderList() {
  const list = visible();
  setHtml($('#list'), list.map((t) => `<div class="card" data-hash="${esc(t.hash)}" role="button" tabindex="0">
    <div class="name">${esc(t.name)}</div>${bar(t.progress, barClass(t))}
    <div class="meta"><span class="st">${esc(stLabel(t))}</span>${[
      t.down > 0 ? '↓ ' + fmtSpeed(t.down) : '', t.up > 0 ? '↑ ' + fmtSpeed(t.up) : '', t.complete ? '' : fmtEta(t.eta),
    ].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('')}</div></div>`).join(''));
  const m = $('#msg');
  const none = !state.servers.length;
  m.hidden = !none && !!list.length;
  if (!m.hidden) m.innerHTML = none ? `<h2>${esc(plain('NoServersTitle'))}</h2>${esc(plain('NoServersText'))}` : esc(plain(state.torrents.length ? 'ListNoMatch' : 'ListEmpty'));
  const b = $('#banner');
  b.hidden = state.conn !== 'error';
  b.textContent = `${tr('MsgListFailed')} ${state.error}`;
}

function renderServers() {
  $('#srv').innerHTML = state.servers.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
  $('#srv').value = state.current || '';
}

function applyI18n() {
  document.documentElement.lang = I18N.lang;
  for (const el of document.querySelectorAll('[data-i18n-ph]')) el.placeholder = plain(el.dataset.i18nPh);
  for (const el of document.querySelectorAll('[data-i18n-title]')) { el.title = plain(el.dataset.i18nTitle); el.setAttribute('aria-label', el.title); }
}

// ---------- Detaljeark ----------
const TABS = [['general', 'TabGeneral'], ['trackers', 'TabTrackers'], ['files', 'TabContent']];
const PRIO = ['PrioSkip', 'PrioNormal', 'PrioHigh'];

function genRow(k, v, cls = '') {
  return v === '' || v == null ? '' : `<div class="gen-row ${cls}"><span class="k">${esc(plain(k))}</span><span class="v">${esc(v)}</span></div>`;
}
function sheetBody(t, d) {
  if (d.tab === 'general') {
    return [
      genRow('ColSize', fmtSize(t.size)), genRow('ColProgress', pct(t.progress)), genRow('ColStatus', stLabel(t)),
      genRow('ColRatio', nf(t.ratio, 2)), genRow('ColSeedTime', t.seedSecs > 0 ? fmtEta(t.seedSecs) : ''),
      genRow('GenSavedIn', t.dir), genRow('ColLabel', t.label),
      genRow('ColSeeds', fmtCount(t.seeds, t.seedsTotal)), genRow('ColPeers', fmtCount(t.peers, t.peersTotal)),
      genRow('GenMessage', t.message, 'bad'),
    ].join('');
  }
  if (d.kind !== d.tab) return '<div class="det-msg">…</div>';
  if (d.error) return `<div class="det-msg bad">${esc(d.error)}</div>`;
  if (!d.data?.length) return `<div class="det-msg">${esc(plain('DetEmpty'))}</div>`;
  if (d.tab === 'trackers') {
    return d.data.map((x) => `<div class="item"><div class="u">${esc(x.url)}</div><div class="sub"><span>${esc(plain(x.enabled ? 'TrkEnabled' : 'TrkDisabled'))}</span><span>${esc(plain('ColSeeds'))} ${x.seeds}</span><span>${esc(plain('ColPeers'))} ${x.peers}</span><span>${esc(plain('ColDownloads'))} ${x.downloads}</span></div></div>`).join('');
  }
  return d.data.map((x, i) => `<div class="item"><div class="u">${esc(x.path)}</div><div class="sub"><span>${esc(fmtSize(x.size))}</span></div>${bar(x.progress, x.progress >= 100 ? 'ok' : x.priority === 0 ? 'idle' : '')}
    <div class="prio-pick">${PRIO.map((k, p) => `<button class="${p === x.priority ? 'on' : ''}" data-prio="${i}:${p}">${esc(plain(k))}</button>`).join('')}</div></div>`).join('');
}
function renderSheet() {
  const d = state.det;
  if (!d) return;
  const t = state.torrents.find((x) => x.hash === d.hash);
  if (!t) { if (state.torrents.length || state.conn === 'ok') closeSheet(); return; }
  $('#sheet .sheet-title').textContent = t.name;
  for (const b of document.querySelectorAll('#sheet [data-tab]')) b.classList.toggle('on', b.dataset.tab === d.tab);
  setHtml($('#sheet .sheet-body'), sheetBody(t, d));
}
function openDetails(hash) {
  state.det = { hash, tab: 'general', kind: null, data: null, error: null };
  const el = document.createElement('div');
  el.innerHTML = `<div class="sheet-head"><div class="sheet-title"></div><button class="icon-btn" data-actions data-i18n-title="MobActions"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="12" cy="19" r="1.2" /></svg></button><button class="icon-btn" data-close data-i18n-title="BtnClose"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
    <div class="sheet-tabs">${TABS.map(([k, key]) => `<button data-tab="${k}">${esc(plain(key))}</button>`).join('')}</div><div class="sheet-body"></div>`;
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return closeSheet();
    if (e.target.closest('[data-actions]')) return openActions(state.det.hash);
    const pb = e.target.closest('[data-prio]');
    if (pb) return setPrio(state.det, ...pb.dataset.prio.split(':').map(Number));
    const b = e.target.closest('[data-tab]');
    if (b && state.det) { state.det.tab = b.dataset.tab; renderSheet(); poll(); }
  });
  applyI18nIn(el);
  openSheet(el);
  renderSheet();
}
async function setPrio(d, i, prio) {
  if (d.data?.[i]) d.data[i].priority = prio; // vises med det samme; næste hentning bekræfter
  renderSheet();
  errToast(await api.setPriority(state.current, d.hash, [i], prio));
  poll();
}
function applyI18nIn(el) {
  for (const b of el.querySelectorAll('[data-i18n-title]')) { b.title = plain(b.dataset.i18nTitle); b.setAttribute('aria-label', b.title); }
}

// ---------- Tilføj, handlinger, bekræftelse ----------
export const sheetEl = (html) => {
  const el = document.createElement('div');
  el.innerHTML = html;
  applyI18nIn(el);
  return el;
};
export const head = (title) => `<div class="sheet-head"><div class="sheet-title">${esc(title)}</div><button class="icon-btn" data-close data-i18n-title="BtnClose"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>`;
export const closeClick = (el, fn) => el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); else fn(e); });
const errToast = (r) => r.error && (toast(`${plain('LblError')}: ${r.error}`, 'error'), true);

function reportAdd(r) {
  if (r.error) return toast(r.error, 'error');
  const { added, errors } = r.value;
  if (added) toast(tr('MsgAdded', { n: added }), 'ok');
  if (errors.length) toast(errors.join('\n'), 'error');
  poll();
}
async function addItems(urls, files) {
  const id = state.current;
  if (/\S/.test(urls)) reportAdd(await api.addUrls(id, urls, { start: true }));
  if (files.length) reportAdd(await api.addFiles(id, files, { start: true }));
}
function openAdd() {
  if (!state.current) return toast(plain('MsgSelectServer'));
  const el = sheetEl(`${head(plain('MagTitle'))}<div class="form"><label>${esc(plain('MagLinks'))}<textarea id="add-text" spellcheck="false" placeholder="magnet:?xt=urn:btih:…"></textarea></label>
    <button class="btn btn-primary" id="add-go">${esc(plain('BtnAdd'))}</button><button class="btn" id="add-file">${esc(plain('MobPickFiles'))}</button>
    <input type="file" id="add-input" accept=".torrent" multiple hidden /></div>`);
  closeClick(el, (e) => {
    if (e.target.closest('#add-go')) { const t = el.querySelector('#add-text').value; closeSheet(); addItems(t, []); }
    else if (e.target.closest('#add-file')) el.querySelector('#add-input').click();
  });
  el.querySelector('#add-input').addEventListener('change', (e) => { const f = [...e.target.files]; closeSheet(); if (f.length) addItems('', f); });
  openSheet(el);
}

// Formular med felterne [{ id, label, value, type }]; giver { id: værdi } eller null
export async function askSheet(title, fields, note = '') {
  const el = sheetEl(`${head(title)}<div class="form">${fields.map((f) => `<label>${esc(plain(f.label))}<input data-f="${f.id}" type="${f.type || 'text'}" ${f.type === 'number' ? 'inputmode="numeric" min="0"' : 'spellcheck="false" autocapitalize="off"'} value="${esc(f.value)}" /></label>`).join('')}
    ${note ? `<p class="note">${esc(note)}</p>` : ''}<div class="row"><button class="btn" data-cancel>${esc(plain('BtnCancel'))}</button><button class="btn btn-primary" data-ok>${esc(plain('BtnSave'))}</button></div></div>`);
  closeClick(el, (e) => {
    if (e.target.closest('[data-ok]')) closeSheet(Object.fromEntries([...el.querySelectorAll('[data-f]')].map((x) => [x.dataset.f, x.value.trim()])));
    else if (e.target.closest('[data-cancel]')) closeSheet();
  });
  return (await openSheet(el)) || null;
}
const parentDir = (t) => (t.dir.endsWith('/' + t.name) ? t.dir.slice(0, -t.name.length - 1) : t.dir);
async function editTorrent(t, kind) {
  const v = kind === 'label'
    ? await askSheet(plain('MenuLabel'), [{ id: 'v', label: 'LabelText', value: t.label }])
    : await askSheet(plain('MenuMove'), [{ id: 'v', label: 'MoveText', value: parentDir(t) }]);
  if (!v || (kind === 'move' && !v.v)) return;
  const r = kind === 'label' ? await api.setLabel(state.current, [t.hash], v.v) : await api.move(state.current, [t.hash], v.v);
  if (!errToast(r) && r.value?.warn) toast(r.value.warn, 'error', 10000);
  poll();
}
export async function openLimits() {
  const id = state.current;
  if (!id) return toast(plain('MsgSelectServer'));
  const r = await api.getLimits(id);
  if (errToast(r)) return;
  const kb = (b) => String(Math.round(b / 1024));
  const v = await askSheet(plain('LimTitle'), [{ id: 'down', label: 'LimDown', value: kb(r.value.down), type: 'number' }, { id: 'up', label: 'LimUp', value: kb(r.value.up), type: 'number' }], tr('LimHint'));
  if (!v) return;
  const b = (s) => Math.max(0, Math.round(Number(s) || 0)) * 1024;
  if (!errToast(await api.setLimits(id, b(v.down), b(v.up)))) toast(plain('LimTitle') + ' ✓', 'ok');
}

// Giver true, hvis brugeren bekræfter; tilbage-knappen og Annuller giver false
export async function confirmSheet(title, body, label) {
  const el = sheetEl(`${head(title)}<div class="form">${body}<div class="row"><button class="btn" data-cancel>${esc(plain('BtnCancel'))}</button><button class="btn btn-danger" data-confirm>${esc(plain(label))}</button></div></div>`);
  closeClick(el, (e) => {
    if (e.target.closest('[data-confirm]')) closeSheet(true);
    else if (e.target.closest('[data-cancel]')) closeSheet();
  });
  return !!(await openSheet(el));
}
async function removeTorrent(t, withData) {
  const list = `<ul><li>${esc(t.name)}</li></ul>`;
  const body = withData
    ? `<p>${esc(tr('DelConfirm', { x: 1 }))}</p>${list}<p class="warn">${esc(tr('DelPermanent'))}</p>`
    : `<p>${esc(tr('MobRemoveConfirm', { x: 1 }))}</p>${list}`;
  if (!(await confirmSheet(plain(withData ? 'MenuDelData' : 'MenuDelTorrent'), body, withData ? 'BtnDelete' : 'MenuRemove'))) return;
  const r = await api.remove(state.current, [t.hash], withData);
  if (!errToast(r) && r.value?.warn) toast(r.value.warn, 'error');
  poll();
}
function openActions(hash) {
  const t = state.torrents.find((x) => x.hash === hash);
  if (!t) return;
  closeSheet(); // lukker evt. detaljearket (og nulstiller state.det), før handlingsarket åbnes
  const item = (a, key, cls = '') => `<button class="btn ${cls}" data-act="${a}">${esc(plain(key))}</button>`;
  const el = sheetEl(`${head(t.name)}<div class="menu">${item('start', 'MenuStart')}${item('stop', 'MenuStop')}${item('recheck', 'MenuRecheck')}${item('label', 'MenuLabel')}${item('move', 'MenuMove')}${item('remove', 'MenuDelTorrent', 'danger')}${item('delete', 'MenuDelData', 'danger')}</div>`);
  closeClick(el, async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (!a) return;
    closeSheet();
    if (a === 'remove' || a === 'delete') return removeTorrent(t, a === 'delete');
    if (a === 'label' || a === 'move') return editTorrent(t, a);
    errToast(await api.action(state.current, a, [hash]));
    poll();
  });
  openSheet(el);
}

// ---------- Åbnet fra andre apps ----------
let pending = { urls: '', files: [] }; // uden server gemmes det, til Task 5 kalder flushOpened efter gemt server
export function flushOpened() {
  if (!state.current || (!pending.urls && !pending.files.length)) return;
  const { urls, files } = pending;
  pending = { urls: '', files: [] };
  return addItems(urls, files);
}
export function addOpened({ urls = '', files = [] }) {
  pending.urls += (pending.urls && urls ? '\n' : '') + urls;
  pending.files.push(...files);
  if (!state.current) { toast(plain('MsgNoServer')); return openEditor(null); }
  return flushOpened();
}
window.torrentryMobile = { addOpened };

// ---------- Hentning ----------
let timer = 0, busy = false, again = false, gen = 0;
export async function poll() {
  clearTimeout(timer);
  const id = state.current;
  if (!id || document.hidden) return;
  if (busy) { again = true; return; }
  busy = true;
  const g = gen;
  const d = state.det;
  const det = d && d.tab !== 'general' ? { kind: d.tab, hash: d.hash } : null;
  const r = await api.poll(id, det);
  busy = false;
  if (g === gen) {
    if (r.error) { state.conn = 'error'; state.error = r.error; } else {
      state.conn = 'ok'; state.error = '';
      state.torrents = r.value.torrents;
      notifyDone(id, state.torrents, tr);
      if (det && state.det === d) Object.assign(d, { kind: det.kind, data: r.value.details, error: r.value.detailsError });
    }
    renderAll();
  }
  if (again || g !== gen) { again = false; poll(); return; }
  timer = setTimeout(poll, POLL_MS);
}
function renderAll() { renderTabs(); renderList(); renderSheet(); }

// Efter gem/slet i editoren: hent serverne forfra; pick vælges, ellers beholdes den aktive (eller den første)
export async function reloadServers(pick) {
  const r = await api.listServers();
  if (r.error) return toast(`${plain('LblError')}: ${r.error}`, 'error');
  state.servers = r.value;
  const has = (id) => state.servers.some((s) => s.id === id);
  const id = has(pick) ? pick : has(state.current) ? state.current : state.servers[0]?.id ?? null;
  if (id && id !== state.current) api.setSelected(id);
  if (pick || id !== state.current) selectServer(id); else renderServers();
}
export function relang() { applyI18n(); renderAll(); }

function selectServer(id) {
  state.current = id;
  gen++;
  state.torrents = [];
  state.conn = 'ok';
  closeSheet();
  renderServers();
  renderAll();
  poll();
}

// ---------- Opdatering ----------
// Ser efter en ny Android-version ved start og i forgrunden, højst én gang i timen.
// manual = "Søg efter opdateringer nu": også når det automatiske tjek er slået fra.
let updAt = 0, updBusy = false;
const updAsked = new Set(); // "Senere" gælder, til appen startes igen
export async function checkUpdate(manual = false) {
  if (updBusy) return;
  // et automatisk tilbud må ikke erstatte et ark, brugeren er i gang med
  if (!manual && (!state.info?.autoUpdate || cur || Date.now() - updAt < 3600e3)) return;
  updBusy = true;
  try {
    updAt = Date.now();
    const r = await api.androidUpdate();
    if (r.error || !r.value) {
      if (manual) toast(r.error ? tr('UpdFailed', { x: r.error }) : plain('UpdNone'), r.error ? 'error' : '');
      return;
    }
    const u = r.value;
    if (!manual && (updAsked.has(u.version) || cur)) return;
    updAsked.add(u.version);
    const el = sheetEl(`${head(tr('UpdTitle', { x: u.version }))}<div class="form"><p>${esc(plain('UpdTextAndroid'))}</p><div class="row"><button class="btn" data-close>${esc(plain('UpdLater'))}</button><button class="btn btn-primary" data-go>${esc(plain('UpdGo'))}</button></div></div>`);
    closeClick(el, (e) => { if (e.target.closest('[data-go]')) closeSheet(true); });
    if (!(await openSheet(el))) return;
    const t = toast(tr('UpdLoading', { x: 0 }), '', 0);
    const i = await api.installAndroidUpdate(u.url, (done, total) => { t.textContent = tr('UpdLoading', { x: total ? Math.round((done / total) * 100) : '…' }); });
    t.remove();
    if (i.error) toast(tr('UpdFailed', { x: i.error }), 'error');
  } finally { updBusy = false; }
}

// ---------- Start ----------
async function init() {
  const info = await api.info();
  state.info = info.value;
  if (state.info) I18N.setLang(state.info.lang);
  applyI18n();
  const sv = await api.listServers();
  state.servers = sv.value || [];
  const err = info.error || sv.error;
  if (err) toast(`${plain('LblError')}: ${err}`, 'error');
  const sel = state.info?.selected;
  state.current = (state.servers.find((s) => s.id === sel) || state.servers[0])?.id ?? null;
  renderServers();
  renderAll();
  poll();
  if (!err && !state.servers.length) openEditor(null);
  setTimeout(() => checkUpdate(), 3000);
}

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (b) { state.filter = b.dataset.f; renderAll(); }
});
$('#search').addEventListener('input', (e) => { state.query = e.target.value; renderList(); });
// Langt tryk (500 ms) på et kort åbner handlingsarket; det efterfølgende klik må ikke åbne detaljerne
let press = null, longPressed = false;
const endPress = () => { if (press) { clearTimeout(press.timer); press = null; } };
$('#list').addEventListener('pointerdown', (e) => {
  const c = e.target.closest('.card');
  if (!c) return;
  longPressed = false;
  press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { press = null; longPressed = true; openActions(c.dataset.hash); }, 500) };
});
$('#list').addEventListener('pointermove', (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) endPress(); });
$('#list').addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerup', () => { endPress(); setTimeout(() => { longPressed = false; }, 300); });
document.addEventListener('pointercancel', endPress);
$('#list').addEventListener('click', (e) => {
  const c = e.target.closest('.card');
  if (c && !longPressed) openDetails(c.dataset.hash);
});
$('#fab').addEventListener('click', openAdd);
$('#srv').addEventListener('change', (e) => { api.setSelected(e.target.value); selectServer(e.target.value); });
$('#btn-refresh').addEventListener('click', poll);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else { poll(); checkUpdate(); } });
$('#btn-settings').addEventListener('click', openSettings);
// onOpened gilder uanset om init fejlede, så åbnede links ikke forsvinder
init().catch((e) => toast(`${plain('LblError')}: ${e.message || e}`, 'error')).finally(() => api.onOpened(addOpened));
