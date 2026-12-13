// Besked, når en download bliver færdig, mens Torrentry henter listen
// (pc: også fra systembakken; telefon: kun mens appen er åben).
// shortcut: kun den valgte server følges; følg alle servere, hvis det savnes
const seen = new Map(); // server-id -> hashes, der ikke var færdige ved sidste hentning

// Torrents, der var ufærdige sidst og er færdige nu. Første hentning giver intet.
export function newlyDone(id, torrents) {
  const before = seen.get(id);
  seen.set(id, new Set(torrents.filter((t) => !t.complete).map((t) => t.hash)));
  return before ? torrents.filter((t) => t.complete && before.has(t.hash)) : [];
}

export function notifyOn() {
  try { return localStorage.getItem('notifyDone') !== '0'; } catch { return true; }
}
export function setNotify(on) {
  try { localStorage.setItem('notifyDone', on ? '1' : '0'); } catch { /* gælder så til appen lukkes */ }
  if (on) permitted();
}
async function permitted() {
  const n = window.__TAURI__?.notification;
  if (!n) return null;
  if (await n.isPermissionGranted()) return n;
  return (await n.requestPermission()) === 'granted' ? n : null;
}

export async function notifyDone(id, torrents, tr) {
  const list = newlyDone(id, torrents);
  if (!list.length || !notifyOn()) return;
  try {
    const n = await permitted();
    n?.sendNotification({ title: tr('NotifyTitle'), body: list.length === 1 ? list[0].name : tr('NotifyMany', { x: list.length }) });
  } catch { /* en besked er ikke vigtig nok til at vise en fejl */ }
}
