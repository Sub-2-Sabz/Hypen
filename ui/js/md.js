// A small, safe markdown renderer for chat replies (no innerHTML, so model output can never inject markup),
// plus helpers that split AI replies into text, proposed actions and quick-reply chips.
import { h } from './lib.js';

/** Pull ```hypen-actions and ```hypen-chips blocks out of a reply. Tolerates a block cut off by the token limit. */
export function extractBlocks(raw) {
  let text = String(raw || ''), actions = [], chips = [], sheet = null;
  const take = (name, parse) => {
    const re = new RegExp('```\\s*' + name + '[^\\n]*\\n([\\s\\S]*?)(?:```|$)', 'g');
    text = text.replace(re, (_, body) => { try { parse(JSON.parse(body.trim())); } catch { /* cut-off or invalid JSON: drop the block */ } return ''; });
  };
  take('hypen-actions', v => { actions = (Array.isArray(v) ? v : [v]).filter(a => a && typeof a.type === 'string').slice(0, 12); });
  take('hypen-chips', v => { chips = (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 90)).slice(0, 4); });
  take('hypen-sheet', v => { if (v && typeof v === 'object' && !Array.isArray(v)) sheet = v; });
  return { text: text.trim(), actions, chips, sheet };
}

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(__[^_\n]+?__)|(~~[^~\n]+?~~)|(\*[^*\s][^*\n]*?\*)|((?<![\w])_[^_\s][^_\n]*?_(?![\w]))|(\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/;

/** Inline markdown -> DOM nodes. */
export function inline(text) {
  const out = [];
  let rest = String(text);
  for (let guard = 0; rest && guard < 400; guard++) {
    const m = INLINE.exec(rest);
    if (!m) { out.push(rest); break; }
    if (m.index) out.push(rest.slice(0, m.index));
    const t = m[0];
    if (m[1]) out.push(h('code', {}, t.slice(1, -1)));
    else if (m[2] || m[3]) out.push(h('strong', {}, inline(t.slice(2, -2))));
    else if (m[4]) out.push(h('s', {}, inline(t.slice(2, -2))));
    else if (m[5] || m[6]) out.push(h('em', {}, inline(t.slice(1, -1))));
    else {
      const mm = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(t);
      out.push(h('a', { href: mm[2], target: '_blank', rel: 'noopener noreferrer' }, mm[1]));
    }
    rest = rest.slice(m.index + t.length);
  }
  return out;
}

const isRule = (l) => /^\s*([-*_])(\s*\1){2,}\s*$/.test(l);
const bullet = (l) => /^(\s*)([-*•+])\s+(.*)$/.exec(l);
const numbered = (l) => /^(\s*)(\d{1,3})[.)]\s+(.*)$/.exec(l);
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
const CALLOUT = { tip: 'Tip', idea: 'Idea', warn: 'Careful' };

/** Block-level markdown -> a div.md element. */
export function renderMd(text) {
  const root = h('div', { class: 'md' });
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    // fenced code
    if (/^\s*```/.test(l)) {
      const buf = []; i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      root.append(h('pre', {}, h('code', {}, buf.join('\n'))));
      continue;
    }
    const hd = /^(#{1,4})\s+(.*)$/.exec(l);
    if (hd) { root.append(h('div', { class: `md-h md-h${Math.min(3, hd[1].length)}` }, inline(hd[2].replace(/\s*#+\s*$/, '')))); i++; continue; }
    if (isRule(l)) { root.append(h('hr')); i++; continue; }
    const co = /^\s*!(tip|idea|warn)\s+(.*)$/i.exec(l);
    if (co) {
      const kind = co[1].toLowerCase(), buf = [co[2]]; i++;
      while (i < lines.length && lines[i].trim() && !/^\s*!(tip|idea|warn)\s/i.test(lines[i]) && !bullet(lines[i]) && !/^\s*>/.test(lines[i])) buf.push(lines[i++]);
      root.append(h('div', { class: `md-callout ${kind}` }, h('b', {}, CALLOUT[kind]), h('span', {}, inline(buf.join(' ')))));
      continue;
    }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      root.append(h('blockquote', {}, renderMd(buf.join('\n')).childNodes));
      continue;
    }
    if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      root.append(h('div', { class: 'md-table' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(c => h('th', {}, inline(c))))),
        h('tbody', {}, rows.map(r => h('tr', {}, head.map((_, k) => h('td', {}, inline(r[k] || ''))))))))); 
      continue;
    }
    if (bullet(l) || numbered(l)) {
      // nested lists by indentation
      const items = [];
      while (i < lines.length && (bullet(lines[i]) || numbered(lines[i]))) {
        const m = bullet(lines[i]) || numbered(lines[i]);
        items.push({ indent: m[1].replace(/\t/g, '  ').length, ordered: !!numbered(lines[i]) && !bullet(lines[i]), text: m[3], num: numbered(lines[i]) && !bullet(lines[i]) ? +m[2] : 0 });
        i++;
        // continuation line (indented, not a list item)
        while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !bullet(lines[i]) && !numbered(lines[i])) items[items.length - 1].text += ' ' + lines[i++].trim();
      }
      root.append(buildList(items));
      continue;
    }
    // paragraph
    const buf = [l.trim()]; i++;
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,4}\s|>|!(tip|idea|warn)\s)/i.test(lines[i]) && !bullet(lines[i]) && !numbered(lines[i]) && !isRule(lines[i])) buf.push(lines[i++].trim());
    root.append(h('p', {}, inline(buf.join(' '))));
  }
  return root;
}

function buildList(items) {
  const base = Math.min(...items.map(x => x.indent));
  const build = (from, level) => {
    const first = items[from];
    const ol = first.ordered;
    const list = h(ol ? 'ol' : 'ul', ol && first.num > 1 ? { start: first.num } : {});
    let k = from;
    while (k < items.length && items[k].indent >= level) {
      if (items[k].indent > level && k > from) { k++; continue; }
      const li = h('li', {}, inline(items[k].text));
      let j = k + 1;
      if (j < items.length && items[j].indent > items[k].indent) {
        const sub = build(j, items[j].indent);
        li.append(sub.list); j = sub.next;
      }
      list.append(li);
      k = j;
      if (k < items.length && items[k].indent === level && items[k].ordered !== ol) break;
    }
    return { list, next: k };
  };
  const out = h('div', { class: 'md-list' });
  let k = 0;
  while (k < items.length) { const r = build(k, Math.max(base, items[k].indent)); out.append(r.list); if (r.next <= k) break; k = r.next; }
  return out.childNodes.length === 1 ? out.firstChild : out;
}

/** Plain text for copying: markers stripped. */
export function mdToPlain(text) {
  return extractBlocks(text).text
    .replace(/^\s*```.*$/gm, '').replace(/^\s*#{1,4}\s+/gm, '').replace(/^\s*>\s?/gm, '')
    .replace(/^\s*!(tip|idea|warn)\s+/gim, '').replace(/^\s*[-*•+]\s+/gm, '- ')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2').replace(/(?<![\w*])[*_]([^*_\n]+)[*_](?![\w*])/g, '$1').replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)').replace(/\n{3,}/g, '\n\n').trim();
}

/** What "Insert at cursor" should insert: the quoted manuscript text if the reply has any, else the plain text. */
export function insertable(text) {
  const t = extractBlocks(text).text;
  const quotes = t.split('\n').filter(l => /^\s*>/.test(l)).map(l => l.replace(/^\s*>\s?/, '').trim()).filter(Boolean);
  return quotes.length ? quotes.join('\n\n').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(?<![\w*])\*([^*\n]+)\*(?![\w*])/g, '$1') : mdToPlain(t);
}
