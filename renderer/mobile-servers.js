// Telefonskærmen: tandhjulsmenu (servere, sprog, om) og server-editor. Spejler pc-udgavens editor.
/* global I18N, Theme */
import { esc } from './format.js';
import { state, openSheet, closeSheet, toast, sheetEl, head, closeClick, confirmSheet, reloadServers, relang, flushOpened, checkUpdate, openLimits } from './mobile.js';
import { notifyOn, setNotify } from './notify.js';

const api = window.api;
const tr = (k, v) => I18N.t(k, v);
const plain = (k) => I18N.plain(tr(k));

const field = (id, label, input) => `<label id="ed-${id}-wrap"><span>${label}</span>${input}</label>`;
let editorEl = null;

// Kaldes også ved første start og når noget åbnes uden server; et allerede åbent og delvist udfyldt skema røres ikke
export function openEditor(s) {
  if (editorEl?.isConnected) return;
  const types = state.info?.types || {};
  // info() fejlede: uden servertyper kan skemaet ikke vises
  if (!Object.keys(types).length) { toast(plain('LblError'), 'error'); return; }
  const el = sheetEl(`${head(plain(s ? 'SrvEdit' : 'SrvNew'))}<form class="form" id="ed-form" autocomplete="off" novalidate>
    ${field('type', esc(plain('SrvClient')), `<select id="ed-type">${Object.entries(types).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('')}</select>`)}
    ${field('name', esc(plain('SrvName')), '<input id="ed-name" />')}
    <label><span id="ed-url-label"></span><input id="ed-url" type="url" spellcheck="false" autocapitalize="off" /></label>
    ${field('user', esc(plain('SrvUser')), '<input id="ed-user" spellcheck="false" autocapitalize="off" />')}
    ${field('pass', esc(plain('SrvPass')), '<input id="ed-pass" type="password" autocomplete="new-password" />')}
    <label class="check"><input type="checkbox" id="ed-noSSL" /> <span>${esc(plain('SrvNoSSL'))}</span></label>
    <p class="warn" id="ed-err" hidden></p><pre id="ed-out" hidden></pre>
    <div class="row"><button type="button" class="btn" id="ed-test">${esc(plain('BtnTest'))}</button><button type="submit" class="btn btn-primary" id="ed-save">${esc(plain('BtnSave'))}</button></div>
    ${s ? `<button type="button" class="btn btn-danger" id="ed-delete">${esc(plain('BtnDelete'))}</button>` : '<span id="ed-delete" hidden></span>'}</form>`);
  const q = (id) => el.querySelector('#ed-' + id);
  q('type').value = s ? s.type : 'rtorrent';
  q('name').value = s ? s.name : '';
  q('url').value = s ? s.url : 'https://';
  q('user').value = s ? s.user : '';
  q('pass').placeholder = s?.hasPassword ? plain('PassKeep') : '';
  q('noSSL').checked = !!s?.noSSL;
  const typeChanged = () => {
    const ty = types[q('type').value];
    q('url-label').textContent = I18N.plain(tr(ty.passOnly ? 'UrlHintPassOnly' : 'UrlHint', { x: `https://${tr('ExampleUser')}.server.usbx.me${ty.example}` }));
    q('user-wrap').hidden = ty.passOnly;
  };
  q('type').addEventListener('change', typeChanged);
  typeChanged();
  // seedDays/seedDelete har ingen felter her; en eksisterende servers værdier sendes med uændret
  const input = () => ({ id: s?.id, type: q('type').value, name: q('name').value, url: q('url').value, user: q('user').value, pass: q('pass').value, noSSL: q('noSSL').checked, seedDays: s?.seedDays, seedDelete: s?.seedDelete });
  const showErr = (m) => { q('err').textContent = m || ''; q('err').hidden = !m; };
  closeClick(el, async (e) => {
    if (e.target.closest('#ed-test')) {
      showErr('');
      q('out').hidden = false;
      q('out').textContent = plain('Testing');
      const r = await api.testServer(input());
      if (el.isConnected) q('out').textContent = r.error || r.value;
    } else if (e.target.closest('#ed-delete') && s) {
      if (await confirmSheet(plain('SrvEdit'), `<p>${esc(tr('SrvConfirmDelete', { x: s.name }))}</p>`, 'BtnDelete')) {
        await api.deleteServer(s.id);
        await reloadServers();
      } else openEditor(s);
    }
  });
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    // et dobbelttryk må ikke gemme to servere
    const save = q('save');
    if (save.disabled) return;
    save.disabled = true;
    try {
      const r = await api.saveServer(input());
      if (r.error) return showErr(r.error);
      closeSheet();
      await reloadServers(!s || state.current === r.value.id ? r.value.id : undefined); // ny server vælges; en rettet aktiv server hentes forfra
      flushOpened();
    } finally { save.disabled = false; }
  });
  editorEl = el;
  openSheet(el);
  q('name').focus();
}

const THEMES = { dark: 'ThemeDark', light: 'ThemeLight', system: 'ThemeSystem' };
export function openSettings() {
  const el = sheetEl(`${head(plain('Settings'))}<div class="form">
    <div class="sec">${esc(plain('SrvTitle'))}</div>
    ${state.servers.map((s) => `<button class="btn left" data-edit="${esc(s.id)}">${esc(s.name)}</button>`).join('')}
    <button class="btn btn-primary" data-new>${esc(plain('SrvNew'))}</button>
    ${state.current ? `<button class="btn" data-limits>${esc(plain('LimTitle'))}</button>` : ''}
    <label class="check"><input type="checkbox" data-notify ${notifyOn() ? 'checked' : ''} /> <span>${esc(plain('NotifyDone'))}</span></label>
    <div class="sec">${esc(plain('MenuLanguage'))}</div>
    <div class="langs">${Object.entries(I18N.LANGS).map(([k, n]) => `<button class="btn ${k === I18N.lang ? 'btn-primary' : ''}" data-lang="${k}">${esc(n)}</button>`).join('')}</div>
    <div class="sec">${esc(plain('Theme'))}</div>
    <div class="langs">${['dark', 'light', 'system'].map((k) => `<button class="btn ${k === Theme.get() ? 'btn-primary' : ''}" data-theme="${k}">${esc(plain(THEMES[k]))}</button>`).join('')}</div>
    <div class="sec">${esc(tr('AboutTitle', { x: 'Torrentry' }))}</div><p>${esc(state.info?.version || '')}</p>
    <label class="check"><input type="checkbox" data-auto ${state.info?.autoUpdate ? 'checked' : ''} /> <span>${esc(plain('AutoUpdate'))}</span></label>
    <button class="btn" data-check>${esc(plain('CheckNow'))}</button></div>`);
  el.querySelector('[data-notify]').addEventListener('change', (e) => setNotify(e.target.checked));
  el.querySelector('[data-auto]').addEventListener('change', (e) => {
    state.info.autoUpdate = e.target.checked;
    api.setAutoUpdate(e.target.checked);
  });
  closeClick(el, async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.check !== undefined) { closeSheet(); checkUpdate(true); }
    else if (b.dataset.limits !== undefined) openLimits();
    else if (b.dataset.theme) { Theme.set(b.dataset.theme); openSettings(); }
    else if (b.dataset.new !== undefined) openEditor(null);
    else if (b.dataset.edit) openEditor(state.servers.find((s) => s.id === b.dataset.edit));
    else if (b.dataset.lang) {
      I18N.setLang(b.dataset.lang);
      const r = await api.setLang(I18N.lang);
      if (r.error) toast(`${plain('LblError')}: ${r.error}`, 'error');
      relang();
      openSettings();
    }
  });
  openSheet(el);
}
