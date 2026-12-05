// Mørkt (standard) eller lyst tema. Indlæses som almindeligt script i <head>, så temaet
// er sat, før siden tegnes. Valget huskes i localStorage, der er hurtigt at læse.
(() => {
  const root = document.documentElement;
  const read = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
  // Titellinjen i Windows og statuslinjen på Android følger med
  const native = (t) => {
    window.__TAURI__?.window?.getCurrentWindow().setTheme(t).catch(() => {});
    window.TorrentryUi?.setLightBars(t === 'light');
  };
  root.dataset.theme = read() === 'light' ? 'light' : 'dark';
  window.Theme = {
    get: () => root.dataset.theme,
    set(t) {
      root.dataset.theme = t;
      try { localStorage.setItem('theme', t); } catch { /* temaet gælder så kun til appen lukkes */ }
      native(t);
    },
  };
  addEventListener('DOMContentLoaded', () => native(root.dataset.theme));
})();
