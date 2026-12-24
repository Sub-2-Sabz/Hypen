// Pure parsers for the three photo sources. No imports, so they can be tested without a browser.
// Every parser returns the same shape: {id, name, from, image, blurb, url, source, kind}.

/** Turn markup and spoiler tags from site descriptions into short plain text. */
export function plain(text, max = 600) {
  let t = String(text || '')
    .replace(/~!.*?!~/gs, '')                       // AniList spoilers
    .replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/__([^_]+)__/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return t;
}

const https = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');

export function parseAniList(json) {
  const list = json?.data?.Page?.characters;
  if (!Array.isArray(list)) return [];
  return list.map(c => {
    const media = c.media?.nodes?.[0]?.title;
    return { id: `anilist:${c.id}`, name: c.name?.full || '', from: media?.english || media?.romaji || '', image: https(c.image?.large), blurb: plain(c.description), url: https(c.siteUrl), source: 'AniList', kind: 'fictional' };
  }).filter(x => x.name && x.image);
}

export function parseJikan(json) {
  const list = json?.data;
  if (!Array.isArray(list)) return [];
  return list.map(c => ({ id: `mal:${c.mal_id}`, name: (c.name || '').split(',').reverse().map(s => s.trim()).join(' ').trim(), from: '', image: https(c.images?.jpg?.image_url) || https(c.images?.webp?.image_url), blurb: plain(c.about), url: https(c.url), source: 'MyAnimeList', kind: 'fictional' }))
    .filter(x => x.name && x.image && !/questionmark/.test(x.image));
}

export function parseWiki(json) {
  const pages = json?.query?.pages;
  if (!pages) return [];
  return Object.values(pages).sort((a, b) => (a.index || 0) - (b.index || 0)).map(p => ({ id: `wiki:${p.pageid}`, name: p.title || '', from: '', image: https(p.thumbnail?.source), blurb: plain(p.extract, 420), url: `https://en.wikipedia.org/?curid=${p.pageid}`, source: 'Wikipedia', kind: 'unknown' }))
    .filter(x => x.name && x.image);
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** 0 to 1: how well a result's name matches what was searched for (word overlap, order-free). */
export function nameScore(query, name) {
  const q = norm(query).split(' ').filter(Boolean), n = norm(name).split(' ').filter(Boolean);
  if (!q.length || !n.length) return 0;
  const hit = q.filter(w => n.includes(w)).length;
  return hit / Math.max(q.length, n.length) * 0.6 + hit / q.length * 0.4;
}

/** Merge results from several sources: best name match first, one entry per name and picture. */
export function mergeRefs(query, lists) {
  const seen = new Set(), out = [];
  for (const r of lists.flat()) {
    const key = norm(r.name) + '|' + r.image;
    const nk = norm(r.name);
    if (seen.has(key) || (seen.has('n:' + nk) && r.source !== 'AniList')) continue;
    seen.add(key); seen.add('n:' + nk);
    out.push({ ...r, score: nameScore(query, r.name) });
  }
  return out.sort((a, b) => b.score - a.score);
}
