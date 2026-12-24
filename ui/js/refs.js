// Finds reference photos online. Free public sources, no keys: AniList and MyAnimeList (Jikan) for fictional characters,
// Wikipedia for public figures and anything else. Everything is cached for the session.
import { httpPost } from './bridge.js';
import { parseAniList, parseJikan, parseWiki, mergeRefs, nameScore } from './refparse.js';

export { nameScore };
const cache = new Map();
const withTimeout = (p, ms = 9000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);

const ANILIST = `query($q:String){Page(perPage:6){characters(search:$q){id siteUrl name{full} image{large} description(asHtml:false) media(perPage:1,sort:POPULARITY_DESC){nodes{title{romaji english}}}}}}`;

export const SOURCES = {
  anilist: async (q) => {
    const r = await httpPost('https://graphql.anilist.co', { 'content-type': 'application/json', accept: 'application/json' }, JSON.stringify({ query: ANILIST, variables: { q } }));
    return parseAniList(JSON.parse(r.text));
  },
  jikan: async (q) => {
    const r = await fetch(`https://api.jikan.moe/v4/characters?q=${encodeURIComponent(q)}&limit=6&order_by=favorites&sort=desc`);
    return parseJikan(await r.json());
  },
  wikipedia: async (q) => {
    const u = `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=6&prop=pageimages%7Cextracts&piprop=thumbnail&pithumbsize=640&exintro=1&explaintext=1&exsentences=3&exlimit=max`;
    const r = await fetch(u);
    return parseWiki(await r.json());
  },
};

/**
 * Search the chosen sources in parallel. A source that fails is skipped; `failed` says which, so the UI can tell the writer.
 * @returns {{results: object[], failed: string[]}}
 */
export async function searchRefs(query, { sources = ['anilist', 'jikan', 'wikipedia'], limit = 12 } = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return { results: [], failed: [] };
  const key = q.toLowerCase() + '|' + sources.join();
  if (cache.has(key)) return cache.get(key);
  const failed = [];
  const lists = await Promise.all(sources.map(async (s) => { try { return await withTimeout(SOURCES[s](q)); } catch { failed.push(s); return []; } }));
  const out = { results: mergeRefs(q, lists).slice(0, limit), failed };
  if (out.results.length || !failed.length) cache.set(key, out);
  return out;
}

/** For AI suggestions ("a character like Miku Nakano"): find the best photo for each, three at a time. */
export async function resolveLikeness(candidates, opts = {}) {
  const out = new Array(candidates.length);
  let next = 0;
  async function worker() {
    while (next < candidates.length) {
      const i = next++, c = candidates[i];
      const sources = c.kind === 'real' ? ['wikipedia'] : ['anilist', 'jikan', 'wikipedia'];
      const { results } = await searchRefs(c.from && c.kind !== 'real' ? `${c.name}` : c.name, { sources, limit: 6 });
      const best = results.find(r => nameScore(c.name, r.name) >= 0.5) || null;
      out[i] = { ...c, hit: best };
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return out;
}
