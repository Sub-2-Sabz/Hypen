// Version and release-file logic with no browser dependencies, so it can be tested on its own.

/** "v1.0.12" -> [1,0,12]. Missing parts count as 0; junk gives null. */
export function parseVersion(v) {
  const m = String(v ?? '').trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? [+m[1], +(m[2] || 0), +(m[3] || 0)] : null;
}
/** -1, 0 or 1. Unreadable versions never count as newer. */
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

export const isNewer = (latest, current) => compareVersions(latest, current) > 0;

/** Pick the release file for a platform. env = { appimage, pkg } from the desktop shell (Linux only). */
export function pickAsset(assets, plat, env = {}) {
  const list = (assets || []).map(a => ({ ...a, n: String(a.name || '').toLowerCase() }));
  const find = (re) => list.find(a => re.test(a.n));
  if (plat === 'android') return find(/android.*\.apk$/) || find(/\.apk$/) || null;
  if (plat === 'windows') return find(/setup\.exe$/) || find(/\.msi$/) || null;
  if (plat === 'linux') {
    if (env.appimage) return find(/\.appimage$/) || null;
    if (env.pkg === 'rpm') return find(/\.rpm$/) || find(/\.appimage$/) || null;
    if (env.pkg === 'deb') return find(/\.deb$/) || find(/\.appimage$/) || null;
    return find(/\.appimage$/) || find(/\.deb$/) || find(/\.rpm$/) || null;
  }
  return null;
}

/** "owner/name" from what a person might paste: a URL, "owner/name" or with .git. */
export function cleanRepo(v) {
  const m = String(v || '').trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').match(/^([\w.-]+)\/([\w.-]+)/);
  return m ? `${m[1]}/${m[2].replace(/\.git$/i, '')}` : '';
}
