// Book details: cover, genres, tags, synopsis. Shared by the library and the publish screen.
import { h, ic, icon, btn, sheet, toast, field, input, textarea, select, seg } from './lib.js';
import { S, touch } from './state.js';
import { effectiveStyle, detectStyle } from './aictx.js';
import { pickFile } from './bridge.js';
import { fetchDetails, detailsReview } from './autofill.js';
import { stack } from './fonts.js';

export const GENRES = ['Action', 'Adventure', 'Comedy', 'Contemporary', 'Drama', 'Fantasy', 'Historical', 'Horror', 'Mystery', 'Psychological', 'Romance', 'Satire', 'Sci-fi', 'Short Story', 'Tragedy',
  'Thriller', 'Dystopian', 'Urban Fantasy', 'Epic Fantasy', 'Cyberpunk', 'Slice of Life', 'Young Adult', 'Supernatural', 'Crime', 'Western', 'Literary'];
export const TAGS = ['Anti-Hero Lead', 'Cultivation', 'Dungeon', 'Female Lead', 'GameLit', 'Grimdark', 'Hard Sci-fi', 'Harem', 'High Fantasy', 'Isekai', 'Loop', 'Low Fantasy', 'LitRPG', 'Magic', 'Male Lead', 'Martial Arts',
  'Multiple Lead Characters', 'Non-Human Lead', 'Portal Fantasy', 'Post Apocalyptic', 'Progression', 'Reader Interactive', 'Reincarnation', 'School Life', 'Secret Identity', 'Slow Romance', 'Space Opera',
  'Steampunk', 'Strategy', 'Summoned Hero', 'Super Heroes', 'Survival', 'Time Travel', 'Villainous Lead', 'Virtual Reality', 'War and Military', 'Weak to Strong', 'Wuxia', 'Xianxia', 'Cozy'];
export const WARNINGS = ['Profanity', 'Sexual Content', 'Graphic Violence', 'Sensitive Content', 'AI-Assisted Content', 'AI-Generated Content'];
const STATUS = [['ongoing', 'Ongoing'], ['completed', 'Completed'], ['hiatus', 'Hiatus'], ['stub', 'Stub']];

export const COVER_W = 600, COVER_H = 800;

/**
 * Fit an image into the cover shape and shrink it. Returns a JPEG data URL.
 * mode "fit" (default) keeps the whole image on a blurred copy of itself so nothing is cut off;
 * mode "fill" crops it to 3:4.
 */
export async function coverFromFile(file, mode = 'fit') {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = COVER_W; c.height = COVER_H;
  const g = c.getContext('2d');
  const cover = Math.max(COVER_W / bmp.width, COVER_H / bmp.height);
  const draw = (k, filter) => {
    const w = bmp.width * k, hgt = bmp.height * k;
    g.filter = filter || 'none';
    g.drawImage(bmp, (COVER_W - w) / 2, (COVER_H - hgt) / 2, w, hgt);
    g.filter = 'none';
  };
  g.fillStyle = '#000'; g.fillRect(0, 0, COVER_W, COVER_H);
  if (mode === 'fill') draw(cover);
  else {
    draw(cover * 1.1, 'blur(28px) brightness(.55)');
    draw(Math.min(COVER_W / bmp.width, COVER_H / bmp.height));
  }
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.88);
}

export const COVER_STYLES = [['ink', 'Ink', '#000', '#fff'], ['paper', 'Paper', '#f4f1ea', '#111'], ['slate', 'Slate', '#2b2f36', '#eef0f3'], ['sepia', 'Sepia', '#d9c7a1', '#2e2314']];

/** A simple typographic cover in the HyPen style: cut corner and three lines of text. */
export function designCover(title, author, styleKey = 'ink') {
  const [, , bg, fg] = COVER_STYLES.find(s => s[0] === styleKey) || COVER_STYLES[0];
  const c = document.createElement('canvas');
  c.width = COVER_W; c.height = COVER_H;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, COVER_W, COVER_H);
  // the cut corner, in the logo's diagonal
  const cut = 120;
  g.fillStyle = fg; g.globalAlpha = .14;
  g.beginPath(); g.moveTo(COVER_W - cut, 0); g.lineTo(COVER_W, cut); g.lineTo(COVER_W, 0); g.closePath(); g.fill();
  g.globalAlpha = 1;
  g.strokeStyle = fg; g.lineWidth = 3; g.globalAlpha = .5;
  g.beginPath(); g.moveTo(COVER_W - cut, 0); g.lineTo(COVER_W, cut); g.stroke();
  g.globalAlpha = 1;
  // three bars
  g.fillStyle = fg;
  [[70, 58], [70, 34], [70, 46]].forEach(([x, w], i) => g.fillRect(x, 96 + i * 16, w * 3.2, 7));
  const font = stack(S.settings.font).includes('var(') ? 'Georgia, "Times New Roman", serif' : stack(S.settings.font);
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const words = String(title || 'Untitled').trim().split(/\s+/);
  let size = 92, lines = [];
  const wrap = () => {
    g.font = `700 ${size}px ${font}`;
    lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > COVER_W - 140 && cur) { lines.push(cur); cur = w; } else cur = t; }
    lines.push(cur);
  };
  wrap();
  while ((lines.length > 5 || Math.max(...lines.map(l => g.measureText(l).width)) > COVER_W - 140) && size > 36) { size -= 4; wrap(); }
  const lh = size * 1.12, top = 330;
  g.fillStyle = fg;
  lines.forEach((l, i) => g.fillText(l, 70, top + i * lh));
  if (author) { g.font = `500 34px ${font}`; g.globalAlpha = .85; g.fillText(String(author), 70, COVER_H - 80); g.globalAlpha = 1; }
  return c.toDataURL('image/jpeg', 0.9);
}

/** A set of toggle chips with an "add your own" box. */
function chips(options, selected, onChange, { custom = true, placeholder = 'Add your own' } = {}) {
  const wrap = h('div', { class: 'stack', style: { gap: '8px' } });
  const draw = () => {
    const all = [...options, ...selected.filter(s => !options.includes(s))];
    const box = input({ placeholder, 'aria-label': placeholder, enterkeyhint: 'done', autocapitalize: 'words' });
    const add = () => { const v = box.value.trim().slice(0, 40); if (v && !selected.some(s => s.toLowerCase() === v.toLowerCase())) { selected.push(v); onChange(selected); } box.value = ''; draw(); };
    box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    wrap.replaceChildren(
      h('div', { class: 'row wrap' }, all.map(o => h('button', { class: 'chip sl', 'aria-pressed': String(selected.includes(o)), onClick: () => { const i = selected.indexOf(o); i < 0 ? selected.push(o) : selected.splice(i, 1); onChange(selected); draw(); } }, o))),
      custom && h('div', { class: 'row' }, box, btn('Add', add, 'tonal')));
  };
  draw();
  wrap.redraw = draw;
  return wrap;
}

/** Cover picker block: preview plus the three ways to set it. `get`/`set` read and write the data URL. */
export function coverEditor(get, set, getTitle, getAuthor) {
  const prev = h('div', { class: 'cover-preview' });
  let style = 'ink', mode = 'fit', lastFile = null;
  const apply = async () => { try { set(await coverFromFile(lastFile, mode)); draw(); } catch { toast('That image could not be opened.'); } };
  const draw = () => {
    const c = get();
    prev.style.backgroundImage = c ? `url(${c})` : '';
    prev.classList.toggle('empty', !c);
    prev.replaceChildren(c ? null : h('span', { class: 'muted t-small' }, 'No cover yet'));
    actions.replaceChildren(
      btn(c ? 'Replace image' : 'Choose image', async () => { const f = await pickFile('image/*'); if (!f) return; lastFile = f; await apply(); }, 'tonal', 'image'),
      lastFile && seg([['fit', 'Whole image'], ['fill', 'Fill cover']], mode, v => { mode = v; apply(); }),
      btn('Design one', () => { set(designCover(getTitle(), getAuthor(), style)); draw(); }, 'outlined'),
      c && btn('Remove', () => { set(''); draw(); }, 'text'));
  };
  const actions = h('div', { class: 'row wrap' });
  const styles = h('div', { class: 'row wrap' }, COVER_STYLES.map(([k, label, bg, fg]) => h('button', { class: 'chip sl tone', style: { background: bg, color: fg }, 'aria-label': `Design a ${label} cover`, onClick: () => { style = k; set(designCover(getTitle(), getAuthor(), k)); draw(); } }, label)));
  draw();
  return h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px' } }, prev, h('div', { class: 'stack grow', style: { gap: '12px' } }, actions, h('div', { class: 't-label muted' }, 'Quick designs'), styles, h('p', { class: 't-small muted' }, 'Covers are 3:4, the shape Royal Road uses. “Whole image” keeps every edge; “Fill cover” crops to fit.')));
}

/** The full details sheet for one book. */
export function bookDetailsSheet(b, onSaved) {
  b.genres ||= []; b.tags ||= []; b.warnings ||= [];
  b.style ||= { tense: 'auto', pov: 'auto', dialect: 'auto', notes: '' };
  detectStyle(b).then(() => redrawStyle()).catch(() => {});
  const draft = { style: { ...b.style }, title: b.title, author: b.author || '', synopsis: b.synopsis || '', status: b.status || 'ongoing', type: b.type || 'original', cover: b.cover || '', genres: [...b.genres], tags: [...b.tags], warnings: [...b.warnings] };
  const t = input({ value: draft.title, 'aria-label': 'Title' }), a = input({ value: draft.author, placeholder: 'Pen name' });
  const syn = textarea({ value: draft.synopsis, rows: 6, placeholder: 'What is it about? Royal Road shows this under your cover.', onInput: () => { count.textContent = `${syn.value.length} characters`; } });
  const count = h('span', { class: 't-small muted' }, `${draft.synopsis.length} characters`);
  const styleBox = h('div', { class: 'stack card outlined' });
  const redrawStyle = () => {
    const e = effectiveStyle({ ...b, style: draft.style });
    const tag = (x) => x.by === 'detected' && x.v !== 'unknown' ? ` · detected: ${x.v}` : '';
    styleBox.replaceChildren(
      h('div', { class: 't-title-m' }, 'Writing style'),
      h('p', { class: 't-small muted' }, 'The AI follows these so it never drifts out of your tense or point of view. “Auto” reads it from your chapters.'),
      h('div', { class: 't-label muted' }, 'Tense' + (draft.style.tense === 'auto' ? tag(e.tense) : '')),
      seg([['auto', 'Auto'], ['past', 'Past'], ['present', 'Present']], draft.style.tense, v => { draft.style.tense = v; redrawStyle(); }),
      h('div', { class: 't-label muted' }, 'Point of view' + (draft.style.pov === 'auto' ? tag(e.pov) : '')),
      seg([['auto', 'Auto'], ['first', 'First'], ['second', 'Second'], ['third', 'Third']], draft.style.pov, v => { draft.style.pov = v; redrawStyle(); }),
      h('div', { class: 't-label muted' }, 'Spelling'),
      seg([['auto', 'Auto'], ['us', 'US'], ['uk', 'UK']], draft.style.dialect, v => { draft.style.dialect = v; redrawStyle(); }),
      field('Style notes for the AI', textarea({ rows: 3, value: draft.style.notes, placeholder: 'e.g. Sarcastic first-person narrator. Short punchy paragraphs. No adverbs.', onInput: ev => { draft.style.notes = ev.target.value; } })));
  };
  redrawStyle();
  const gChips = chips(GENRES, draft.genres, v => draft.genres = v, { placeholder: 'Add a genre' });
  const tChips = chips(TAGS, draft.tags, v => draft.tags = v, { placeholder: 'Add a tag' });
  const wChips = chips(WARNINGS, draft.warnings, v => draft.warnings = v, { custom: false });
  const fillBtn = btn('Fill with AI', async () => {
    fillBtn.disabled = true; fillBtn.classList.add('busy');
    try {
      const p = await fetchDetails(b, { synopsis: syn.value });
      detailsReview(p, draft, (patch) => {
        if (patch.synopsis) { syn.value = patch.synopsis; count.textContent = `${syn.value.length} characters`; }
        for (const [k, c] of [['genres', gChips], ['tags', tChips], ['warnings', wChips]]) if (patch[k]) { draft[k].splice(0, draft[k].length, ...patch[k]); c.redraw(); }
        if (patch.style) { Object.assign(draft.style, patch.style); redrawStyle(); }
        if (patch.title) t.value = patch.title;
      });
    } catch (e) { toast(e.message); }
    finally { fillBtn.disabled = false; fillBtn.classList.remove('busy'); }
  }, 'tonal');
  const aiBox = h('div', { class: 'ai-fill' }, h('span', { class: 'ai-fill-ico', html: icon('ai') }), h('div', { class: 'grow' }, h('b', {}, 'Let the AI fill this in'), h('span', {}, 'It reads your chapters and proposes a synopsis, genres, tags and style. You review it first, or fill everything in by hand below.')), fillBtn);
  const body = h('div', { class: 'stack', style: { gap: '20px' } },
    coverEditor(() => draft.cover, v => draft.cover = v, () => t.value, () => a.value),
    field('Title', t), field('Author', a),
    h('div', { class: 'stack', style: { gap: '4px' } }, field('Synopsis', syn), count),
    aiBox,
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Genres'), gChips),
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Tags'), tChips),
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Content warnings'), wChips),
    styleBox,
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Status'), seg(STATUS, draft.status, v => draft.status = v)),
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Kind'), seg([['original', 'Original'], ['fanfic', 'Fan fiction']], draft.type, v => draft.type = v)));
  sheet({ title: 'Book details', cls: 'tall', body, actions: (close) => [btn('Cancel', close, 'text'), btn('Save', () => {
    if (!t.value.trim()) return toast('Give your book a title.');
    Object.assign(b, { title: t.value.trim(), author: a.value.trim(), synopsis: syn.value.trim(), status: draft.status, type: draft.type, cover: draft.cover, genres: draft.genres, tags: draft.tags, warnings: draft.warnings, style: draft.style });
    touch(b); close(); onSaved?.();
  })] });
}

export const statusLabel = (b) => (STATUS.find(s => s[0] === (b.status || 'ongoing')) || STATUS[0])[1];
