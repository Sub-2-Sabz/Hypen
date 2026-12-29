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

/** Decode the few entities GitHub puts in its feeds. */
const unent = (t) => String(t || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
/** Plain text from the HTML GitHub puts in release notes (lists become lines). */
function htmlToNotes0(html) {
  return unent(html).replace(/<\/(p|li|h\d|div|ul|ol)>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
}
export function htmlToNotes(html) {
  return unent(htmlToNotes0(html)).replace(/\n{3,}/g, '\n\n').trim();
}
/** Newest release from `https://github.com/<repo>/releases.atom`. This feed needs no token and has no rate limit. */
export function parseReleaseFeed(xml) {
  const e = String(xml || '').match(/<entry>[\s\S]*?<\/entry>/);
  if (!e) return null;
  const href = (e[0].match(/<link[^>]+href="([^"]+\/releases\/tag\/[^"]+)"/) || [])[1];
  if (!href) return null;
  const tag = decodeURIComponent(href.split('/releases/tag/')[1]);
  const body = (e[0].match(/<content[^>]*>([\s\S]*?)<\/content>/) || [])[1] || '';
  return { tag_name: tag, name: unent((e[0].match(/<title>([\s\S]*?)<\/title>/) || [])[1] || tag), body: htmlToNotes(body), html_url: unent(href) };
}
/** The files every release carries, named by the build workflow, so no API is needed to find them. */
export function releaseAssets(repo, tag) {
  const v = String(tag).replace(/^v/i, '');
  const base = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/`;
  return [`HyPen-${v}-android-arm64.apk`, `HyPen-${v}-windows-x64-setup.exe`, `HyPen-${v}-windows-x64.msi`,
    `HyPen-${v}-linux-x64.AppImage`, `HyPen-${v}-linux-x64.deb`, `HyPen-${v}-linux-x64.rpm`].map(name => ({ name, browser_download_url: base + name, size: 0 }));
}
