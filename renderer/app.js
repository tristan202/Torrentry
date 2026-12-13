// Appens logik bag brugerfladen: servere, adgangskoder, klienter og hentning.
// Svarer til main.js i Electron-versionen og stiller det samme `api` til
// rådighed for renderer.js. Rust-siden (src-tauri) står for HTTP, filer og
// Windows' legitimationsadministrator.
/* global I18N */
import * as backends from './backends/index.js';
import { unb64, request } from './backends/common.js';
import { pickAndroid } from './update.js';

const { invoke } = window.__TAURI__.core;
const t = (k, v) => I18N.t(k, v);

// ---------- Lager (i %APPDATA%\Torrentry, samme mappe som før) ----------
const SERVERS = 'Torrentry/servers.v3.json'; // 2.x's servers.json røres ikke
const PREFS = 'Torrentry/prefs.json';
async function readJson(rel, fallback) {
  try { return JSON.parse(((await invoke('read_data', { rel })) ?? '').replace(/^﻿/, '')); } catch { return fallback; }
}
const writeJson = (rel, data) => invoke('write_data', { rel, text: JSON.stringify(data, null, 2) });
const readPrefs = () => readJson(PREFS, {});
const writePrefs = async (p) => writeJson(PREFS, { ...(await readPrefs()), ...p });
const readServers = () => readJson(SERVERS, []);
const writeServers = (s) => writeJson(SERVERS, s);

const getPass = async (id) => (await invoke('secret_get', { id })) || '';
const setPass = (id, pass) => invoke('secret_set', { id, pass });
const sanitize = async (s) => ({ ...s, hasPassword: !!(await getPass(s.id)) });

// Første start: hent serverne fra 2.x (servers.json, adgangskoder dekrypteres)
// eller ellers fra PureBasic-versionens servers.ini
async function migrate() {
  if ((await invoke('read_data', { rel: SERVERS })) != null) return;
  const old = await readJson('Torrentry/servers.json', null);
  if (Array.isArray(old)) {
    const pw = await invoke('electron_decrypt', { blobs: old.map((s) => s.pass || '') });
    for (const [i, s] of old.entries()) if (pw[i]) await setPass(s.id, pw[i]);
    await writeServers(old.map(({ pass, ...s }) => s));
    return;
  }
  for (const rel of ['Torrentry/servers.ini', 'rTorrentRemote/servers.ini']) {
    const text = await invoke('read_data', { rel });
    if (text != null) return importIni(text);
  }
}
async function importIni(text) {
  const ini = {};
  let sec = '';
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const s = line.match(/^\s*\[(.+)\]\s*$/);
    if (s) { sec = s[1]; ini[sec] = {}; continue; }
    const kv = line.match(/^\s*([^=;]+?)\s*=\s*(.*?)\s*$/);
    if (kv && sec) ini[sec][kv[1]] = kv[2];
  }
  // Den gamle tilsløring: hvert tegn som 4 hex-cifre
  const obfDec = (h) => (h.match(/.{4}/g) || []).map((x) => String.fromCharCode(parseInt(x, 16))).join('');
  const servers = [];
  for (let i = 0; i < (Number(ini.General?.Count) || 0); i++) {
    const g = ini['Server' + i];
    if (!g) continue;
    const s = { id: crypto.randomUUID(), name: g.Name || '', type: backends.typeKey(g.Type), url: g.Url || '', user: g.User || '', noSSL: g.NoSSL === '1' };
    await setPass(s.id, obfDec(g.Pass || ''));
    servers.push(s);
  }
  await writeServers(servers);
  const sel = servers[Number(ini.General?.Selected) || 0];
  const lang = String(ini.View?.Language || '').toLowerCase();
  await writePrefs({ selected: sel ? sel.id : null, ...(I18N.LANGS[lang] ? { lang } : {}) });
}

function fromInput(input) {
  const type = backends.typeKey(input.type);
  const s = {
    id: input.id || crypto.randomUUID(),
    name: String(input.name || '').trim(),
    type,
    url: backends.normalizeUrl(type, input.url),
    user: backends.TYPES[type].passOnly ? '' : String(input.user || ''),
    noSSL: !!input.noSSL,
    // Seedgrænse i døgn (0 = ingen); bagefter slettes torrent og data, eller kun torrenten
    seedDays: Math.max(0, Number(String(input.seedDays || '').replace(',', '.')) || 0),
    seedDelete: input.seedDelete === 'torrent' ? 'torrent' : 'data',
  };
  if (!s.name || !/^https?:\/\/./i.test(s.url)) throw new Error(t('MsgFillNameUrl'));
  return s;
}

// Én klient pr. server, så login/session-id genbruges mellem kaldene
const clients = new Map();
async function client(id) {
  if (!clients.has(id)) {
    const s = (await readServers()).find((x) => x.id === id);
    if (!s) throw new Error(t('MsgNoServer'));
    clients.set(id, backends.create({ ...s, pass: await getPass(id) }));
  }
  return clients.get(id);
}

// Filvælger til .torrent-filer; giver [] hvis den lukkes uden valg
function pickFiles() {
  return new Promise((resolve) => {
    const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.torrent' });
    inp.onchange = () => resolve([...inp.files]);
    inp.oncancel = () => resolve([]);
    inp.click();
  });
}

// Svar som { value } eller { error }, ligesom IPC'en i Electron-versionen
const wrap = (fn) => async (...args) => {
  try { return { value: await fn(...args) }; } catch (e) { return { error: String(e?.message || e) }; }
};

const ready = migrate();

window.api = {
  info: wrap(async () => {
    await ready;
    const p = await readPrefs();
    return {
      version: await window.__TAURI__.app.getVersion(),
      canEncrypt: true,
      lang: p.lang || I18N.detect(navigator.language),
      selected: p.selected || null,
      tray: { minimize: !!p.minToTray, close: !!p.closeToTray },
      autoUpdate: p.autoUpdate !== false,
      types: Object.fromEntries(Object.entries(backends.TYPES).map(([k, v]) => [k, { name: v.name, example: v.example, passOnly: v.passOnly }])),
    };
  }),
  setLang: wrap((l) => writePrefs({ lang: l })),
  setSelected: wrap((id) => writePrefs({ selected: id })),
  // Minimér/luk til systembakken; show/quit er de oversatte menutekster
  setAutoUpdate: wrap((on) => writePrefs({ autoUpdate: on })),
  // Ny version (Tauri-updateren læser latest.json på den nyeste GitHub-udgivelse)?
  // Giver et Update-objekt med downloadAndInstall(), eller null – også hvis tjekket fejler
  checkUpdate: () => window.__TAURI__.updater.check().catch(() => null),
  // Android: { version, url, size } for en nyere udgivelse på GitHub, eller null
  androidUpdate: wrap(async () => {
    const r = await request('https://api.github.com/repos/tristan202/Torrentry/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json' } });
    if (r.status !== 200) throw new Error(`GitHub: HTTP ${r.status}`);
    return pickAndroid(JSON.parse(r.text), await window.__TAURI__.app.getVersion());
  }),
  // Henter APK'en (onProgress(done, total) undervejs) og åbner Androids installationsdialog
  installAndroidUpdate: wrap(async (url, onProgress) => {
    const off = await window.__TAURI__.event.listen('update-progress', (e) => onProgress(e.payload.done, e.payload.total));
    try { await invoke('download_update', { url }); } finally { off(); }
    if (!window.TorrentryUpdate?.install()) throw new Error('installer unavailable');
  }),
  setTray: wrap(async ({ minimize, close, show, quit }) => {
    await writePrefs({ minToTray: minimize, closeToTray: close });
    await invoke('set_tray', { minimize, close, showLabel: show, quitLabel: quit });
  }),

  listServers: wrap(async () => Promise.all((await readServers()).map(sanitize))),
  saveServer: wrap(async (input) => {
    const list = await readServers();
    const s = fromInput(input);
    if (input.pass) await setPass(s.id, input.pass);
    const i = list.findIndex((x) => x.id === s.id);
    if (i >= 0) list[i] = s; else list.push(s);
    await writeServers(list);
    clients.delete(s.id);
    return sanitize(s);
  }),
  deleteServer: wrap(async (id) => {
    await writeServers((await readServers()).filter((s) => s.id !== id));
    await setPass(id, '');
    clients.delete(id);
  }),
  // Tester med felterne fra formularen; er adgangskoden tom, bruges den gemte
  testServer: wrap(async (input) => {
    const s = fromInput(input);
    return backends.create({ ...s, pass: input.pass || (input.id ? await getPass(input.id) : '') }).test();
  }),

  // Listen og (hvis en torrent er valgt) den åbne detaljefane i ét kald
  poll: wrap(async (id, det) => {
    const c = await client(id);
    const torrents = await c.list();
    let details = null, detailsError = null;
    if (det && det.kind && det.hash) {
      try { details = await c.details(det.kind, det.hash); } catch (e) { detailsError = String(e.message || e); }
    }
    return { torrents, details, detailsError };
  }),
  // Færdige torrents, der har seedet længere end serverens grænse. Pr. server med en grænse:
  // { id, server, withData, torrents: [{ hash, name }] }, eller { id, server, error }
  seedDue: wrap(async () => {
    const out = [];
    for (const s of await readServers()) {
      if (!(s.seedDays > 0)) continue;
      try {
        const old = (await (await client(s.id)).list()).filter((x) => x.complete && x.seedSecs >= s.seedDays * 86400);
        out.push({ id: s.id, server: s.name, withData: s.seedDelete !== 'torrent', torrents: old.map(({ hash, name }) => ({ hash, name })) });
      } catch (e) {
        out.push({ id: s.id, server: s.name, error: String(e?.message || e) });
      }
    }
    return out;
  }),
  action: wrap(async (id, act, hashes) => (await client(id)).action(act, hashes)),
  remove: wrap(async (id, hashes, withData) => (await client(id)).remove(hashes, withData)),
  getLimits: wrap(async (id) => (await client(id)).getLimits()),
  setLimits: wrap(async (id, down, up) => (await client(id)).setLimits(down, up)),
  setLabel: wrap(async (id, hashes, label) => (await client(id)).setLabel(hashes, label)),
  move: wrap(async (id, hashes, dir) => (await client(id)).move(hashes, dir)),
  setPriority: wrap(async (id, hash, files, prio) => (await client(id)).setPriority(hash, files, prio)),

  // .torrent-filer som File-objekter; uden filer vises en filvælger
  addFiles: wrap(async (id, files, opts = {}) => {
    files ??= await pickFiles();
    const c = await client(id);
    let added = 0;
    const errors = [];
    for (const f of files) {
      try {
        if (f.size <= 0 || f.size > 30e6) throw new Error(t('MsgBadSize', { x: f.name }));
        await c.addFile(new Uint8Array(await f.arrayBuffer()), opts.start !== false, opts.dir || '');
        added++;
      } catch (e) {
        errors.push(t('MsgCouldNotAdd', { x: f.name }) + ' ' + e.message);
      }
    }
    return { added, errors };
  }),
  // Magnet-links og .torrent-filer, som Torrentry er startet med (fra browseren
  // eller Stifinder). fn får { urls, files } – ved start og hver gang der kommer flere.
  onOpened(fn) {
    const take = async () => {
      const o = await invoke('take_opened');
      if (o.magnets.length || o.files.length) fn({ urls: o.magnets.join('\n'), files: o.files.map((f) => new File([unb64(f.data)], f.name)) });
    };
    window.__TAURI__.event.listen('opened', take);
    // Android: appen kan være åbnet af et link, mens den lå i baggrunden, og
    // MainActivity sender torrentry-opened, når en delt fil er læst færdig
    if (navigator.userAgent.includes('Android')) {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) take(); });
      addEventListener('torrentry-opened', take);
    }
    take();
  },
  // Magnet-links og http(s)-links, ét pr. linje
  addUrls: wrap(async (id, text, opts = {}) => {
    const c = await client(id);
    let added = 0;
    const errors = [];
    for (const ln of String(text || '').split(/\r?\n|\r/).map((s) => s.trim())) {
      if (!/^(magnet:|https?:)/i.test(ln)) continue;
      try { await c.addUrl(ln, opts.start !== false, opts.dir || ''); added++; } catch (e) { errors.push(t('MsgAddError', { x: e.message })); }
    }
    return { added, errors };
  }),
};
