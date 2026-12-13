// Tema: 'dark' (standard), 'light' eller 'system' (følger Windows/Android). Indlæses som
// almindeligt script i <head>, så temaet er sat, før siden tegnes. Valget huskes i
// localStorage, der er hurtigt at læse.
(() => {
  const root = document.documentElement;
  const media = matchMedia('(prefers-color-scheme: light)');
  const win = () => window.__TAURI__?.window?.getCurrentWindow();
  let choice;
  try { choice = localStorage.getItem('theme'); } catch { /* fx privat tilstand */ }
  if (!['light', 'system'].includes(choice)) choice = 'dark';

  const apply = () => {
    const t = choice === 'system' ? (media.matches ? 'light' : 'dark') : choice;
    root.dataset.theme = t;
    // Titellinjen i Windows (null = følg systemet) og statuslinjen på Android følger med
    win()?.setTheme(choice === 'system' ? null : t).catch(() => {});
    window.TorrentryUi?.setLightBars(t === 'light');
  };
  media.addEventListener('change', () => { if (choice === 'system') apply(); });

  window.Theme = {
    get: () => choice,
    set(t) {
      choice = t;
      try { localStorage.setItem('theme', t); } catch { /* gælder så kun til appen lukkes */ }
      apply();
    },
  };
  apply();
  // Pc-vinduet starter skjult (tauri.conf.json), så det ikke blinker mørkt før temaet er sat
  addEventListener('DOMContentLoaded', () => {
    apply();
    requestAnimationFrame(() => win()?.show().catch(() => {}));
  });
})();
