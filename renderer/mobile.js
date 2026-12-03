// Telefonskærmen: serverliste, filtre, søgning, kort og detaljeark.
// Bruger window.api fra app.js, ligesom pc-udgaven. Opgave 4 og 5 bygger videre på
// openSheet/closeSheet, toast, state og poll herunder.
/* global I18N */
import { FILTERS, STATUS, esc, nf, fmtSize, fmtSpeed, fmtEta, fmtCount, pct } from './format.js';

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

export function toast(text, kind = '') {
  const el = Object.assign(document.createElement('div'), { className: 'toast ' + kind, textContent: text });
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4000);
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
  return d.data.map((x) => `<div class="item"><div class="u">${esc(x.path)}</div><div class="sub"><span>${esc(fmtSize(x.size))}</span><span>${esc(plain(PRIO[x.priority] || 'PrioNormal'))}</span></div>${bar(x.progress, x.progress >= 100 ? 'ok' : x.priority === 0 ? 'idle' : '')}</div>`).join('');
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
  el.innerHTML = `<div class="sheet-head"><div class="sheet-title"></div><button class="icon-btn" data-close data-i18n-title="BtnClose"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
    <div class="sheet-tabs">${TABS.map(([k, key]) => `<button data-tab="${k}">${esc(plain(key))}</button>`).join('')}</div><div class="sheet-body"></div>`;
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return closeSheet();
    const b = e.target.closest('[data-tab]');
    if (b && state.det) { state.det.tab = b.dataset.tab; renderSheet(); poll(); }
  });
  applyI18nIn(el);
  openSheet(el);
  renderSheet();
}
function applyI18nIn(el) {
  for (const b of el.querySelectorAll('[data-i18n-title]')) { b.title = plain(b.dataset.i18nTitle); b.setAttribute('aria-label', b.title); }
}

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
      if (det && state.det === d) Object.assign(d, { kind: det.kind, data: r.value.details, error: r.value.detailsError });
    }
    renderAll();
  }
  if (again || g !== gen) { again = false; poll(); return; }
  timer = setTimeout(poll, POLL_MS);
}
function renderAll() { renderTabs(); renderList(); renderSheet(); }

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

// ---------- Start ----------
async function init() {
  const info = await api.info();
  state.info = info.value;
  if (state.info) I18N.setLang(state.info.lang);
  applyI18n();
  const sv = await api.listServers();
  state.servers = sv.value || [];
  const sel = state.info?.selected;
  state.current = (state.servers.find((s) => s.id === sel) || state.servers[0])?.id ?? null;
  renderServers();
  renderAll();
  poll();
}

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (b) { state.filter = b.dataset.f; renderAll(); }
});
$('#search').addEventListener('input', (e) => { state.query = e.target.value; renderList(); });
$('#list').addEventListener('click', (e) => {
  const c = e.target.closest('.card');
  if (c) openDetails(c.dataset.hash);
});
$('#srv').addEventListener('change', (e) => { api.setSelected(e.target.value); selectServer(e.target.value); });
$('#btn-refresh').addEventListener('click', poll);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else poll(); });
init();
