// One character: hero, tabs (Looks, Mind, Story, Board, Chat) and everything editable in place.
import { h, ic, icon, iconBtn, btn, menu, sheet, toast, confirmSheet, textarea } from './lib.js';
import { S, touch } from './state.js';
import { ask, aiReady } from './ai.js';
import { renderMd, extractBlocks, mdToPlain } from './md.js';
import { applyAction } from './actions.js';
import { pickFile } from './bridge.js';
import { fileToDataUrl, isData } from './imgs.js';
import { searchRefs } from './refs.js';
import { countUp } from './stats.js';
import { likenessSheet, mentions } from './likeness.js';
import { LOOK_FIELDS, MIND_FIELDS, STORY_FIELDS, SCORES, ROLES, normalizeSheet, applySheetPatch, sheetText, completeness, nameHue, initials } from './castdata.js';
import { radar, fly, flip, stagger, tilt, still } from './charfx.js';

export const coverOf = (c) => (c.refs || []).find(r => r.id === c.cover) || (c.refs || [])[0] || null;
const copy = (text, msg = 'Copied.') => { navigator.clipboard?.writeText(text); toast(msg); };

/** Photo (or a coloured monogram) with the cut corner from the logo. */
export function portrait(c, cls = '') {
  const cv = coverOf(c);
  return h('div', { class: `portrait ${cls}`, style: { '--hue': nameHue(c.name) } },
    cv ? h('img', { src: cv.image, alt: `${c.name}`, referrerpolicy: 'no-referrer', onError: (e) => e.target.remove() }) : null, h('span', { class: 'mono' }, initials(c.name)));
}

/** Text that turns into a box when tapped, and saves when you leave it. */
function editable(value, onSave, { placeholder = 'Tap to add', multiline = true } = {}) {
  const el = h('div', { class: 'ed' + (value ? '' : ' empty'), tabindex: 0, role: 'button' }, value || placeholder);
  const open = () => {
    const ta = textarea({ rows: 2, value, class: 'ed-input' }); ta.value = value || '';
    el.replaceWith(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    const fit = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }; fit(); ta.addEventListener('input', fit);
    const done = () => { const v = ta.value.trim(); if (v !== (value || '')) { value = v; onSave(v); } el.textContent = value || placeholder; el.classList.toggle('empty', !value); ta.replaceWith(el); };
    ta.addEventListener('blur', done); ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { ta.value = value || ''; ta.blur(); } if (e.key === 'Enter' && !e.shiftKey && !multiline) { e.preventDefault(); ta.blur(); } });
  };
  el.addEventListener('click', open); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  return el;
}
const spec = (label, node, i = 0) => h('div', { class: 'spec', style: { '--i': i } }, h('span', { class: 'spec-l' }, label), node);

/**
 * ctx: { c, onBack, openOther(c), redraw(), visualize(c), pickRefs(c) }
 * Returns { el, setTab, reveal }.
 */
export function characterPage(ctx) {
  const { c } = ctx;
  c.sheet = normalizeSheet(c.sheet); c.refs ||= []; c.chat ||= [];
  const save = () => { syncBible(); touch(); };
  const syncBible = () => { for (const k of ['eyes', 'hair']) if (!c[k] && c.sheet.look[k]) c[k] = c.sheet.look[k].slice(0, 40); };
  let tab = ctx.tab || 'looks', lastIdx = 0;
  const TABS = [['looks', 'Looks', 'eye'], ['mind', 'Mind', 'brain'], ['story', 'Story', 'book'], ['board', 'Board', 'image'], ['chat', 'Chat', 'ai']];
  const root = h('div', { class: 'view char-page' });
  const pane = h('div', { class: 'cp-pane' });
  const indicator = h('i', { class: 'tab-ind' });
  const tabbar = h('div', { class: 'cp-tabs', role: 'tablist' }, indicator);
  const photoEl = portrait(c, 'cp-photo');

  /* ---------- hero ---------- */
  const cv = coverOf(c);
  const done = completeness(c);
  const ringEl = h('div', { class: 'cp-ring', style: { '--p': done }, title: `${done}% of the sheet is filled in` }, h('b', {}, '0'), h('span', {}, '%'));
  const menuBtn = iconBtn('more', 'More', () => menu([
    { icon: 'edit', label: 'Rename', onSelect: rename },
    { icon: 'users', label: 'Find lookalikes', sub: 'Pick reference photos', onSelect: () => ctx.pickRefs(c) },
    { icon: 'copy', label: 'Copy the whole sheet', onSelect: () => copy(sheetText(c)) },
    c.prevSheet && { icon: 'undo', label: 'Undo the last visualize', sub: 'Go back to the sheet before it', onSelect: () => { c.sheet = c.prevSheet; c.prevSheet = null; save(); ctx.redraw(); toast('Sheet restored.'); } },
    { icon: 'trash', label: 'Delete character', onSelect: async () => { if (await confirmSheet('Delete this character?', `${c.name} and their sheet will be removed.`)) { S.book.bible.cast = S.book.bible.cast.filter(x => x.id !== c.id); touch(); ctx.onBack(true); } } },
  ].filter(Boolean), c.name));
  async function rename() {
    const ta = textarea({ rows: 1, value: c.name }); ta.value = c.name;
    sheet({ title: 'Rename', body: ta, actions: (close) => [btn('Cancel', close, 'text'), btn('Save', () => { const v = ta.value.trim(); if (v) { c.name = v; save(); close(); ctx.redraw(); } })] });
  }
  const roleSeg = h('div', { class: 'cp-roles' }, ROLES.map(([k, l]) => h('button', { class: 'chip sl', 'aria-pressed': String((c.role || '').toLowerCase() === k || (c.role || '').toLowerCase() === l.toLowerCase()), onClick: (e) => { c.role = l; save(); roleSeg.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); } }, l)));
  const hero = h('header', { class: 'cp-hero', style: { '--hue': nameHue(c.name) } },
    h('div', { class: 'cp-bg', style: cv ? { backgroundImage: `url("${cv.image}")` } : {} }),
    h('div', { class: 'cp-top' }, iconBtn('back', 'Back', () => ctx.onBack()), h('span', { class: 'grow' }), menuBtn),
    h('div', { class: 'cp-main' }, photoEl, h('div', { class: 'cp-id' }, h('h1', {}, c.name), editable(c.sheet.tagline, v => { c.sheet.tagline = v; save(); }, { placeholder: 'Add a one-line summary', multiline: false }), roleSeg,
      h('div', { class: 'cp-meta' }, ringEl, c.age ? h('span', { class: 'chip' }, `Age ${c.age}`) : null))),
    h('div', { class: 'cp-actions' }, btn(done > 8 ? 'Visualize again' : 'Visualize', () => ctx.visualize(c), 'filled', 'wand'), btn(c.refs.length ? `${c.refs.length} reference${c.refs.length > 1 ? 's' : ''}` : 'Find lookalikes', () => ctx.pickRefs(c), 'tonal', 'users')));

  /* ---------- tabs ---------- */
  function moveIndicator(animate = true) {
    const b = tabbar.querySelector('[aria-selected=true]'); if (!b) return;
    if (!animate) indicator.style.transition = 'none';
    indicator.style.width = b.offsetWidth + 'px'; indicator.style.transform = `translateX(${b.offsetLeft}px)`;
    if (!animate) { void indicator.offsetWidth; indicator.style.transition = ''; }
  }
  function drawTabs() {
    tabbar.replaceChildren(...TABS.map(([k, l, ico]) => h('button', { role: 'tab', 'aria-selected': String(k === tab), class: 'sl', onClick: () => setTab(k) }, ic(ico), l)), indicator);
    requestAnimationFrame(() => moveIndicator(false));
  }
  function setTab(k) {
    const idx = TABS.findIndex(t => t[0] === k), dir = idx >= lastIdx ? 'fwd' : 'back';
    lastIdx = idx; tab = k; drawTabs();
    pane.dataset.dir = dir; pane.replaceChildren(content[k]()); stagger(pane.firstElementChild);
    requestAnimationFrame(() => moveIndicator(true));
  }

  const empty = (title, text, action) => h('div', { class: 'cp-empty' }, h('div', { class: 'ce-art' }, h('i'), h('i'), h('i')), h('b', {}, title), h('span', {}, text), action);
  const hasAny = () => completeness(c) > 0;
  const fieldRows = (fields, get, set) => fields.map(([k, l], i) => spec(l, editable(get(k), v => { set(k, v); save(); }), i));
  const quote = (text, i) => h('blockquote', { class: 'cp-quote', style: { '--i': i } }, h('p', {}, text),
    h('div', { class: 'row' }, h('button', { class: 'chip sl', onClick: () => copy(text) }, ic('copy'), 'Copy'),
      h('button', { class: 'chip sl', onClick: () => { const r = applyAction({ type: 'append', text }, { flush: ctx.flush, reload: ctx.reload }); toast(r.ok ? 'Added to the end of your chapter.' : r.msg); } }, ic('add'), 'Add to chapter')));
  const section = (title, sub, ...kids) => h('section', { class: 'cp-sec' }, h('div', { class: 'cp-sec-h' }, h('b', {}, title), sub ? h('span', {}, sub) : null), ...kids);

  const content = {
    looks: () => {
      if (!hasAny()) return h('div', { class: 'stack' }, empty('Nothing on the page yet', c.refs.length ? 'Your references are ready. Visualize turns them into a full sheet.' : 'Pick a reference or write a few wishes, then visualize.', btn('Visualize', () => ctx.visualize(c), 'filled', 'wand')));
      const L = c.sheet.look;
      return h('div', { class: 'stack' }, section('Appearance', 'Tap any line to change it', h('div', { class: 'spec-grid' }, fieldRows(LOOK_FIELDS, k => L[k], (k, v) => { L[k] = v; }))),
        c.sheet.lines.length ? section('Write this', 'Ready to paste, in your book’s tense and voice', h('div', { class: 'stack' }, c.sheet.lines.map(quote))) : null);
    },
    mind: () => {
      if (!hasAny()) return h('div', { class: 'stack' }, empty('Their mind is a blank', 'Visualize to get traits, fears, habits and a voice.', btn('Visualize', () => ctx.visualize(c), 'filled', 'wand')));
      const P = c.sheet.personality, scores = SCORES.map(([k, l]) => [l, P.scores[k] || 0]);
      const nums = scores.some(s => s[1]) ? section('Temperament', null, h('div', { class: 'radar-wrap' }, radar(scores))) : null;
      return h('div', { class: 'stack' }, P.traits.length ? section('Traits', null, h('div', { class: 'trait-row' }, P.traits.map((t, i) => h('span', { class: 'trait', style: { '--i': i } }, t)))) : null, nums,
        section('Inside', 'Tap to edit', h('div', { class: 'spec-grid' }, fieldRows(MIND_FIELDS, k => P[k], (k, v) => { P[k] = v; }))),
        c.sheet.dialogue.length ? section('In their words', 'Sample lines for their voice', h('div', { class: 'stack' }, c.sheet.dialogue.map((t, i) => h('blockquote', { class: 'cp-quote say', style: { '--i': i } }, h('p', {}, `“${t.replace(/^[“"]|[”"]$/g, '')}”`), h('button', { class: 'chip sl', onClick: () => copy(t) }, ic('copy'), 'Copy'))))) : null);
    },
    story: () => {
      const S_ = c.sheet.story, others = S.book.bible.cast.filter(x => x.id !== c.id);
      return h('div', { class: 'stack' }, section('Their story', 'Tap to edit', h('div', { class: 'spec-grid' }, fieldRows(STORY_FIELDS, k => S_[k], (k, v) => { S_[k] = v; }))),
        section('Relationships', null, c.sheet.relations.length ? h('div', { class: 'rel-list' }, c.sheet.relations.map((r, i) => { const o = others.find(x => x.name.toLowerCase() === r.name.toLowerCase());
          return h('button', { class: 'rel sl', style: { '--i': i }, onClick: () => o && ctx.openOther(o) }, o ? portrait(o, 'rel-av') : h('span', { class: 'rel-av portrait', style: { '--hue': nameHue(r.name) } }, h('span', { class: 'mono' }, initials(r.name))), h('span', { class: 'grow' }, h('b', {}, r.name), h('small', {}, r.bond)), o ? ic('chev') : null); })) : h('div', { class: 'st-empty' }, 'No relationships yet. Visualize can suggest some, or ask in the chat.'),
          btn('Add a relationship', addRelation, 'text', 'add')));
    },
    board: () => {
      const items = c.refs;
      const add = h('div', { class: 'row wrap' }, btn('Find photos', () => ctx.pickRefs(c), 'tonal', 'search'), btn('Upload a photo', uploadPhoto, 'tonal', 'upload'));
      if (!items.length) return h('div', { class: 'stack' }, empty('Your mood board is empty', 'Collect photos of the look you have in mind. Pin one as the cover.', add));
      return h('div', { class: 'stack' }, add, h('div', { class: 'board' }, items.map((r, i) => h('button', { class: 'pola sl' + (r.id === (coverOf(c) || {}).id ? ' pinned' : ''), style: { '--i': i, '--rot': ((i * 53) % 11 - 5) * 0.6 + 'deg' }, onClick: () => viewRef(r) },
        h('img', { src: r.image, alt: r.name, loading: 'lazy', referrerpolicy: 'no-referrer' }), h('span', { class: 'pola-n' }, r.name), r.id === (coverOf(c) || {}).id ? h('span', { class: 'pola-pin', html: icon('pin') }) : null))));
    },
    chat: () => chatPane(),
  };

  /* ---------- relations, photos ---------- */
  function addRelation() {
    const who = textarea({ rows: 1, placeholder: 'Who?' }), bond = textarea({ rows: 2, placeholder: 'How are they connected?' });
    sheet({ title: 'New relationship', body: h('div', { class: 'stack' }, who, bond), actions: (close) => [btn('Cancel', close, 'text'), btn('Add', () => { if (!who.value.trim()) return; c.sheet.relations.push({ name: who.value.trim(), bond: bond.value.trim() }); save(); close(); setTab('story'); })] });
  }
  async function uploadPhoto() {
    const f = await pickFile('image/*'); if (!f) return;
    try { const image = await fileToDataUrl(f, 720, .8); c.refs.push({ id: 'up:' + Date.now().toString(36), name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'My photo', image, source: 'Upload', uploaded: true }); save(); setTab('board'); toast('Photo added.'); } catch (e) { toast(e.message); }
  }
  function viewRef(r) {
    const pinned = r.id === (coverOf(c) || {}).id;
    const img = h('img', { src: r.image, alt: r.name, class: 'viewer-img', referrerpolicy: 'no-referrer' });
    const body = h('div', { class: 'stack' }, img, h('div', {}, h('b', {}, r.name), r.from ? h('div', { class: 't-small muted' }, r.from) : null), r.blurb ? h('p', { class: 't-small' }, r.blurb) : null,
      h('div', { class: 't-small muted' }, r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, `Source: ${r.source}`) : `Source: ${r.source || 'Upload'}`));
    const s = sheet({ title: 'Reference', cls: 'tall', body, actions: (close) => [btn('Remove', () => { c.refs = c.refs.filter(x => x.id !== r.id); if (c.cover === r.id) c.cover = null; save(); close(); ctx.redraw(); }, 'danger'), !pinned && btn('Pin as cover', async () => { close(); const target = photoEl; await fly(img, target, r.image); c.cover = r.id; save(); ctx.redraw(); }, 'filled', 'pin')] });
  }

  /* ---------- chat ---------- */
  function chatPane() {
    const log = h('div', { class: 'cc-log stack' }), box = textarea({ rows: 1, placeholder: `Ask about ${c.name}`, 'aria-label': 'Message', enterkeyhint: 'send' });
    let pending = [], busy = false;
    const thumbs = h('div', { class: 'cc-thumbs' });
    const drawThumbs = () => thumbs.replaceChildren(...pending.map((p, i) => h('span', { class: 'cc-th' }, h('img', { src: p.thumb, alt: '' }), h('button', { 'aria-label': 'Remove photo', onClick: () => { pending.splice(i, 1); drawThumbs(); } }, ic('close')))));
    const attach = iconBtn('camera', 'Attach a photo', async () => { const f = await pickFile('image/*'); if (!f) return; try { pending.push({ full: await fileToDataUrl(f, 1024, .82), thumb: await fileToDataUrl(f, 160, .7) }); drawThumbs(); } catch (e) { toast(e.message); } });
    box.addEventListener('input', () => { box.style.height = 'auto'; box.style.height = Math.min(130, box.scrollHeight) + 'px'; });
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); } });
    const composer = h('div', { class: 'composer' }, attach, box, iconBtn('send', 'Send', () => send(), { class: 'icon-btn sl send-btn' }));
    const QUICK = ['Describe how they walk into a room', 'Write their first scene introduction', 'What would they never say?', 'Give them a flaw that creates drama'];
    function draw() {
      log.replaceChildren(...(c.chat.length ? c.chat.map((m, i) => bubble(m, i)) : [h('div', { class: 'cc-hello' }, h('b', {}, `Talk about ${c.name}`), h('span', {}, 'Describe what you want, or attach a picture of someone they look like. Ask for lines to paste into your book.'), h('div', { class: 'row wrap' }, QUICK.map(q => h('button', { class: 'chip sl', onClick: () => send(q) }, q))))]),
        busy ? h('div', { class: 'msg ai typing' }, h('div', { class: 'bubble' }, h('i'), h('i'), h('i'))) : null);
      log.parentNode?.scrollTo?.(0, 1e6); requestAnimationFrame(() => log.scrollIntoView?.({ block: 'end' }));
    }
    function bubble(m, i) {
      if (m.role === 'user') return h('div', { class: 'msg user' }, h('div', { class: 'bubble' }, (m.thumbs || []).length ? h('div', { class: 'cc-th-row' }, m.thumbs.map(t => h('img', { src: t, alt: '' }))) : null, m.content));
      const { text, chips, sheet: patch } = extractBlocks(m.content);
      const n = patch ? Object.keys(patch).length : 0;
      return h('div', { class: 'msg ai' + (m.fresh ? ' fresh' : '') }, h('div', { class: 'bubble' }, h('div', { class: 'md' }, renderMd(text)),
        patch ? h('div', { class: 'sheet-patch' }, h('span', {}, ic('wand'), m.applied ? 'Added to the sheet' : `${n} change${n > 1 ? 's' : ''} to the sheet`), !m.applied && btn('Add to sheet', () => { const ch = applySheetPatch(c, patch); m.applied = true; save(); toast(ch.length ? `Updated ${ch.length} field${ch.length > 1 ? 's' : ''}.` : 'Nothing to change.'); draw(); }, 'tonal') ) : null,
        h('div', { class: 'row wrap' }, h('button', { class: 'chip sl', onClick: () => copy(mdToPlain(text)) }, ic('copy'), 'Copy'), ...(i === c.chat.length - 1 ? chips.map(t => h('button', { class: 'chip sl', onClick: () => send(t) }, t)) : []))));
    }
    async function send(text = box.value) {
      text = text.trim(); if ((!text && !pending.length) || busy) return;
      if (!aiReady()) return toast('Add an AI key in Settings first.');
      const imgs = pending.slice(); pending = []; drawThumbs(); box.value = ''; box.style.height = 'auto';
      c.chat.push({ role: 'user', content: text || 'What do you see in this photo for my character?', thumbs: imgs.map(p => p.thumb) }); busy = true; draw();
      try {
        const messages = c.chat.slice(-10).map(m => ({ role: m.role, content: m.role === 'assistant' ? m.content : m.content }));
        const r = await ask('charchat', { messages, name: c.name, sheet: sheetText(c), refs: c.refs.map(x => x.from ? `${x.name} (${x.from})` : x.name).join('; '), images: imgs.map(p => p.full), _book: S.book.id });
        const m = { role: 'assistant', content: r.text, fresh: true }; c.chat.push(m); setTimeout(() => { m.fresh = false; }, 1500);
        const { sheet: patch } = extractBlocks(r.text);
        if (patch && S.settings.ai.edit === 'auto') { const ch = applySheetPatch(c, patch); m.applied = true; if (ch.length) toast(`Updated ${ch.length} field${ch.length > 1 ? 's' : ''} on the sheet.`); }
      } catch (e) { c.chat.pop(); box.value = text; toast(imgs.length ? `${e.message} If your model cannot read photos, pick a vision model in Settings.` : e.message); }
      busy = false; save(); draw();
    }
    const wrap = h('div', { class: 'cc' }, log, thumbs, composer);
    draw();
    return wrap;
  }

  /* ---------- assemble ---------- */
  root.append(h('div', { class: 'scroll cp-scroll' }, hero, tabbar, pane));
  drawTabs(); setTab(tab);
  const stopTilt = tilt(photoEl, { max: 12 });
  countUp(ringEl.firstChild, done, 900, n => String(n));
  return {
    el: root, setTab, photoEl, tab: () => tab,
    destroy: () => stopTilt(),
  };
}
