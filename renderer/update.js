// Opdatering af Android-udgaven: udgivelserne hedder android-v<version> på GitHub
// og har en signeret APK, der ender på _android.apk

// a > b, sammenlignet tal for tal ("1.10.0" > "1.9.9")
export function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

// Den nyeste færdige Android-udgivelse i GitHubs liste, hvis den er nyere end current; ellers null
export function pickAndroid(releases, current) {
  if (!Array.isArray(releases)) return null;
  let best = null;
  for (const r of releases) {
    const m = /^android-v(\d+(?:\.\d+)*)$/.exec(r.tag_name || '');
    const apk = (r.assets || []).find((a) => /_android\.apk$/.test(a.name));
    if (!m || r.draft || r.prerelease || !apk || !newer(m[1], current)) continue;
    if (!best || newer(m[1], best.version)) best = { version: m[1], url: apk.browser_download_url, size: apk.size };
  }
  return best;
}
