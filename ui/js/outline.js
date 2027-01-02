// The scene outline: split a chapter into scenes, show them, and move them around.
// Pure functions work on an HTML string so they can be tested without a browser.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SCENE_TEXT = /^\s*(\*\s*\*\s*\*|\*{3,}|-{3,}|#\s*#\s*#|⁂|~{3,})\s*$/;

/** Child nodes of a chapter as [html, plainText, kind] where kind is 'break', 'heading' or 'text'. */
function blocks(html) {
  const box = document.createElement('div');
  box.innerHTML = html || '';
  return [...box.children].map(el => {
    const text = (el.textContent || '').trim();
    const tag = el.tagName;
    const kind = tag === 'HR' || SCENE_TEXT.test(text) ? 'break' : /^H[1-3]$/.test(tag) ? 'heading' : 'text';
    return { html: el.outerHTML, text, kind };
  });
}

const wordCount = (t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

/**
 * Split into scenes. A scene break (rule, ***) or a heading starts a new scene.
 * Each scene: { n, title, snippet, words, body, block } where `body` is its HTML without the break
 * and `block` is the index of its first block in the chapter (breaks count as blocks).
 */
export function parseScenes(html) {
  const bs = blocks(html);
  const scenes = [];
  let cur = null;
  const open = (i, title = '') => { cur = { title, parts: [], block: i }; scenes.push(cur); };
  bs.forEach((b, i) => {
    if (b.kind === 'break') { open(i + 1); return; }
    if (b.kind === 'heading') { open(i, b.text); cur.parts.push(b); return; }
    if (!cur) open(i);
    cur.parts.push(b);
  });
  return scenes.filter(s => s.parts.length).map((s, n) => {
    const text = s.parts.filter(p => p.kind === 'text').map(p => p.text).join(' ');
    return {
      n, block: s.block,
      title: s.title || (text.slice(0, 48).replace(/\s+\S*$/, '') || 'Empty scene'),
      snippet: text.slice(0, 140), words: wordCount(text),
      body: s.parts.map(p => p.html).join(''),
    };
  });
}

/** Move scene `from` to position `to` and return the chapter HTML. Breaks are rebuilt between scenes. */
export function moveScene(html, from, to) {
  const scenes = parseScenes(html);
  if (from === to || from < 0 || to < 0 || from >= scenes.length || to >= scenes.length) return html;
  const order = scenes.slice();
  order.splice(to, 0, order.splice(from, 1)[0]);
  return order.map(s => s.body).join('<hr class="scene-break">');
}

/** Insert a scene break after the block at `index` (or at the end). */
export function insertBreak(html, index) {
  const bs = blocks(html);
  const at = index == null ? bs.length : Math.min(bs.length, index + 1);
  bs.splice(at, 0, { html: '<hr class="scene-break">' });
  return bs.map(b => b.html).join('');
}

export { esc };
