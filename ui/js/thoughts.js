// Italic direct thoughts. The AI cannot see italics in plain text, so text sent to it carries *asterisks*
// around italic runs, and text it writes back with *asterisks* is inserted as real italics.
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ITALIC_TAGS = new Set(['I', 'EM']);

/** Is this text node inside italic markup (inside `root`)? */
export function isItalicNode(node, root) {
  for (let n = node.parentNode; n && n !== root; n = n.parentNode) {
    if (n.nodeType !== 1) continue;
    if (ITALIC_TAGS.has(n.tagName) || /italic|oblique/.test(n.style?.fontStyle || '')) return true;
  }
  return false;
}

/** [start, end) offsets of italic runs in a text map ({ text, segs:[{node,s,e}] }), merged when touching. */
export function italicRanges(map, root) {
  const out = [];
  for (const g of map.segs) {
    if (!isItalicNode(g.node, root)) continue;
    const last = out[out.length - 1];
    if (last && last[1] >= g.s - 1) last[1] = g.e; else out.push([g.s, g.e]);
  }
  return out;
}

/** `text.slice(from, to)` with *asterisks* around the italic runs. Spaces stay outside the markers. */
export function markItalics(text, ranges, from = 0, to = text.length) {
  let out = '', at = from;
  for (const [rs, re] of ranges) {
    const s = Math.max(rs, from), e = Math.min(re, to);
    if (e <= s) continue;
    out += text.slice(at, s);
    // one pair per line, none for blank runs
    for (const part of text.slice(s, e).split(/(\n)/)) {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(part);
      out += m[2] ? `${m[1]}*${m[2]}*${m[3]}` : part;
    }
    at = e;
  }
  return out + text.slice(at, to);
}

/** Share (0..1) of the letters in [s, e) that are italic. */
export function italicShare(text, ranges, s, e) {
  let all = 0, it = 0;
  for (let i = s; i < e; i++) if (/\S/.test(text[i])) all++;
  if (!all) return 0;
  for (const [rs, re] of ranges) for (let i = Math.max(rs, s); i < Math.min(re, e); i++) if (/\S/.test(text[i])) it++;
  return it / all;
}

const PAIR = /(^|[\s("“‘—\[])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\p{L}\p{N}*])/gu;
/** Remove the asterisk markers, keeping the words. */
export const stripMarks = (s) => String(s ?? '').replace(PAIR, '$1$2');
export const hasMarks = (s) => { PAIR.lastIndex = 0; const r = PAIR.test(String(s ?? '')); PAIR.lastIndex = 0; return r; };
/** Plain text with *x* turned into <em>x</em>, everything else escaped. */
export const marksToHtml = (s) => esc(String(s ?? '')).replace(PAIR, '$1<em>$2</em>').replace(/\n/g, '<br>');
