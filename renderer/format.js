// Delt formatering (pc + telefon). Læser globalThis.I18N ved kald, ikke ved import.
const tr = (k) => globalThis.I18N.t(k);

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const STATUS = {
  downloading: 'StDownloading', seeding: 'StSeeding', checking: 'StChecking', finished: 'StFinished', stopped: 'StStopped',
  paused: 'StPaused', queued: 'StQueued', moving: 'StMoving', allocating: 'StAllocating', error: 'StError', metadata: 'StMetadata',
};
export const FILTERS = [
  ['all', 'FltAll', () => true],
  ['downloading', 'FltDownloading', (t) => t.status === 'downloading'],
  ['seeding', 'FltSeeding', (t) => t.status === 'seeding'],
  ['completed', 'FltCompleted', (t) => t.complete],
  ['stopped', 'FltStopped', (t) => t.stopped],
  ['active', 'FltActive', (t) => t.down > 0 || t.up > 0],
  ['inactive', 'FltInactive', (t) => !t.down && !t.up],
  ['error', 'FltError', (t) => !!t.message],
];

export const nf = (v, d) => v.toLocaleString(globalThis.I18N.locale, { minimumFractionDigits: d, maximumFractionDigits: d });
export function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  const u = ['KiB', 'MiB', 'GiB', 'TiB'];
  let v = b / 1024, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${nf(v, i >= 2 ? 2 : 1)} ${u[i]}`;
}
export const fmtSpeed = (b) => (b > 0 ? fmtSize(b) + '/s' : '');
export function fmtEta(s) {
  if (s < 0) return '∞';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}${tr('UnitDay')} ${h}${tr('UnitHour')}`;
  if (h > 0) return `${h}${tr('UnitHour')} ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}
// Forbundne + sværmens total i parentes, fx "3 (120)" – et hint om en død torrent
export const fmtCount = (n, total) => (total > 0 ? `${n} (${total})` : `${n}`);
export const pct = (p) => `${nf(p, 1)} %`;
