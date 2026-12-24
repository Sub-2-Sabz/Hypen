// The Characters tab: your cast as cards, characters the AI found in your text, and the flows to create,
// find lookalikes for and visualize a character. The page for one character is in charpage.js.
import { h, ic, iconBtn, btn, sheet, toast, switchRow, textarea, uid, seg } from './lib.js';
import { S, touch } from './state.js';
import { ask, aiReady } from './ai.js';
import { excerpts } from './autofill.js';
import { pushBack } from './back.js';
import { pickFile } from './bridge.js';
import { fileToDataUrl } from './imgs.js';
import { likenessSheet, buildSheet, mentions } from './likeness.js';
import { characterPage, portrait } from './charpage.js';
import { emptySheet, completeness, detectNames, parseLoose, ROLES, nameHue } from './castdata.js';
import { flip, tilt, stagger, still } from './charfx.js';

export const newCharacter = (data = {}) => ({ id: uid(), name: 'Unnamed', aliases: '', role: '', age: '', eyes: '', hair: '', status: 'Alive', notes: '', ...data, sheet: data.sheet || emptySheet(), refs: data.refs || [], chat: data.chat || [], wishes: data.wishes || '' });

export function castView(go, host = {}) {
  const root = h('div', { class: 'view cast-view' });
  let openId = null, page = null, unback = null, tabMemory = 'looks', finding = false;
  const cast = () => (S.book.bible.cast ||= []);
  const byId = (id) => cast().find(c => c.id === id);

  function show() { const c = openId && byId(openId); c ? drawPage(c) : (openId = null, drawHub()); }

  /* ---------- hub ---------- */
  function names() { return detectNames(S.book.chapters.map(c => c.text || ''), cast().flatMap(c => [c.name, ...String(c.aliases || '').split(',')])); }
  function card(c, i) {
    const done = completeness(c), tr = c.sheet?.personality?.traits || [];
    const el = h('button', { class: 'cast-card sl', style: { '--i': i }, onClick: () => open(c, el) },
      portrait(c, 'cc-photo'), h('span', { class: 'cc-ring', style: { '--p': done }, title: `${done}% filled in` }, h('b', {}, done)),
      h('span', { class: 'cc-body' }, h('b', {}, c.name), h('span', { class: 'cc-sub' }, c.sheet?.tagline || c.role || 'Not visualized yet'),
        tr.length ? h('span', { class: 'cc-traits' }, tr.slice(0, 3).map(t => h('i', {}, t))) : null));
    tilt(el, { max: 7 });
    return el;
  }
  function drawHub() {
    page?.destroy?.(); page = null;
    const list = cast(), found = names();
    const strip = found.length ? h('section', { class: 'found' }, h('div', { class: 'found-h' }, h('b', {}, 'Found in your chapters'), h('span', {}, 'Tap a name to add them')),
      h('div', { class: 'row wrap' }, found.map((n, i) => h('button', { class: 'chip sl found-chip', style: { '--i': i }, onClick: () => create({ name: n.name }) }, ic('add'), n.name, h('small', {}, `×${n.count}`))))) : null;
    const grid = list.length ? h('div', { class: 'cast-grid' }, list.map(card)) : h('div', { class: 'cast-empty' }, h('div', { class: 'ce-stack' }, h('i'), h('i'), h('i')), h('b', {}, 'Picture your characters'),
      h('span', {}, 'Create one, or let the AI find everyone who appears in your chapters. Show it a photo or name someone they look like, and it writes the sheet.'),
      h('div', { class: 'row wrap', style: { justifyContent: 'center' } }, btn('New character', () => newSheet(), 'filled', 'add'), btn('Find them in my text', scan, 'tonal', 'scan')));
    root.replaceChildren(
      h('div', { class: 'appbar' }, h('div', { class: 'title' }, 'Characters', h('small', {}, `${list.length} in ${S.book.title}`)), iconBtn('scan', 'Find characters with AI', scan), iconBtn('add', 'New character', () => newSheet())),
      h('div', { class: 'scroll stack', style: { padding: '8px 16px 24px', justifyContent: 'flex-start' } }, strip, grid));
    stagger(root.querySelector('.cast-grid') || root, '.cast-grid > *');
  }

  /* ---------- open / close ---------- */
  function open(c, cardEl) {
    const first = cardEl?.querySelector('.portrait')?.getBoundingClientRect();
    openId = c.id; drawPage(c, 'looks');
    if (first && page) requestAnimationFrame(() => flip(first, page.photoEl));
  }
  function drawPage(c, tab = tabMemory) {
    page?.destroy?.(); unback?.();
    unback = pushBack(() => closePage());
    page = characterPage({ c, tab, flush: host.flush, reload: host.reload,
      onBack: (deleted) => closePage(deleted), openOther: (o) => { openId = o.id; drawPage(o, 'looks'); },
      redraw: () => { tabMemory = page?.tab?.() || tabMemory; drawPage(c, tabMemory); },
      visualize: (ch) => visualize(ch), pickRefs: (ch) => pickRefs(ch) });
    root.replaceChildren(page.el);
  }
  function closePage() { tabMemory = page?.tab?.() || 'looks'; openId = null; unback?.(); unback = null; drawHub(); }

  /* ---------- create ---------- */
  function create(data, andOpen = true) {
    const c = newCharacter(data); cast().push(c); touch();
    if (andOpen) { openId = c.id; drawPage(c, 'looks'); }
    return c;
  }
  function newSheet(prefill = {}) {
    let role = prefill.role || '', photo = null;
    const name = textarea({ rows: 1, placeholder: 'Name' }); name.value = prefill.name || '';
    const desc = textarea({ rows: 3, placeholder: 'Describe them, or say who they are like. For example: shy, silver hair, like Miku Nakano' }); desc.value = prefill.wishes || '';
    const thumb = h('div', { class: 'np-thumb' });
    const addPhoto = btn('Add a photo', async () => { const f = await pickFile('image/*'); if (!f) return; try { photo = { full: await fileToDataUrl(f, 1024, .82), small: await fileToDataUrl(f, 720, .8) }; thumb.replaceChildren(h('img', { src: photo.small, alt: '' })); } catch (e) { toast(e.message); } }, 'tonal', 'camera');
    const body = h('div', { class: 'stack' }, name, seg(ROLES, role, v => role = v), desc, h('div', { class: 'row' }, addPhoto, thumb),
      h('p', { class: 't-small muted' }, 'A photo of a drawn or fictional character works best. For photos of real people the AI only describes the look.'));
    const go_ = (find) => { const nm = name.value.trim(); if (!nm) return toast('Give them a name first.'); s.close();
      const c = create({ name: nm, role: ROLES.find(r => r[0] === role)?.[1] || '', wishes: desc.value.trim(), refs: photo ? [{ id: 'up:' + Date.now().toString(36), name: 'My photo', image: photo.small, source: 'Upload', uploaded: true }] : [] });
      if (find) pickRefs(c, photo ? [photo.full] : []); };
    const s = sheet({ title: 'New character', cls: 'tall', body, actions: (close) => [btn('Cancel', close, 'text'), btn('Create', () => go_(false), 'tonal'), btn('Create and find lookalikes', () => go_(true), 'filled', 'users')] });
  }

  /* ---------- scan the manuscript ---------- */
  async function scan() {
    if (finding) return; if (!aiReady()) return toast('Add an AI key in Settings first.');
    if (S.book.chapters.reduce((n, c) => n + (c.words || 0), 0) < 80) return toast('Write a little more first. The AI needs a few paragraphs.');
    finding = true; toast('Reading your chapters…');
    try {
      const known = cast().map(c => c.name).join(', ');
      const r = await ask('cast', { known, earlier: excerpts(S.book, 9000), _book: S.book.id });
      const list = parseLoose(r.text, '[').filter(x => x?.name).map(x => ({ name: String(x.name).trim().slice(0, 60), role: String(x.role || ''), summary: String(x.summary || '').slice(0, 220), look: String(x.look || '').slice(0, 300) }))
        .filter(x => !cast().some(c => c.name.toLowerCase() === x.name.toLowerCase())).slice(0, 12);
      if (!list.length) return toast('No new characters found.');
      const on = new Set(list.map((_, i) => i));
      const body = h('div', { class: 'stack', style: { gap: '2px', margin: '0 -16px' } }, list.map((x, i) => switchRow(x.name, [x.role, x.summary].filter(Boolean).join(' · '), true, v => v ? on.add(i) : on.delete(i))));
      sheet({ title: `Found ${list.length} ${list.length > 1 ? 'characters' : 'character'}`, cls: 'tall', body, actions: (close) => [btn('Cancel', close, 'text'), btn('Add selected', () => {
        for (const i of on) { const x = list[i]; const sh = emptySheet(); sh.tagline = x.summary; cast().push(newCharacter({ name: x.name, role: ROLES.find(r => x.role.toLowerCase().startsWith(r[0].slice(0, 4)))?.[1] || '', sheet: sh, wishes: x.look ? `From your text: ${x.look}` : '' })); }
        touch(); close(); drawHub(); toast(`Added ${on.size}.`); })] });
    } catch (e) { toast(e.message); } finally { finding = false; }
  }

  /* ---------- references and visualize ---------- */
  function pickRefs(c, images = []) {
    const description = [c.wishes, c.sheet?.tagline, mentions(S.book, c.name, 700)].filter(Boolean).join(' ').slice(0, 1400);
    likenessSheet({ description, images, picked: c.refs, bookId: S.book.id, onDone: (refs) => {
      const uploads = c.refs.filter(r => r.uploaded); c.refs = [...refs, ...uploads.filter(u => !refs.some(r => r.id === u.id))]; if (!c.cover || !c.refs.some(r => r.id === c.cover)) c.cover = c.refs[0]?.id || null; touch();
      openId = c.id; drawPage(c, 'board');
      if (refs.length) setTimeout(() => visualize(c, images), 450);
    } });
  }
  async function visualize(c, images = []) {
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    const wishes = textarea({ rows: 3, placeholder: 'Anything to keep or change? For example: older, tired, always wears a scarf' }); wishes.value = c.wishes || '';
    const body = h('div', { class: 'stack' }, h('p', { class: 't-small muted' }, c.refs.length ? `Using ${c.refs.map(r => r.name).join(', ')} as reference.` : 'No references yet. The AI will work from your wishes and anything your chapters say about them.'), wishes,
      !c.refs.length && btn('Pick references first', () => { s.close(); pickRefs(c, images); }, 'text', 'users'));
    const s = sheet({ title: `Visualize ${c.name}`, body, actions: (close) => [btn('Cancel', close, 'text'), btn('Build the sheet', () => { c.wishes = wishes.value.trim(); close(); run(c, images); }, 'filled', 'wand')] });
  }
  async function run(c, images) {
    const ups = (c.refs || []).filter(r => r.uploaded && r.image.startsWith('data:')).slice(0, 3).map(r => r.image);
    const job = buildSheet({ c, refs: c.refs.filter(r => !r.uploaded), wishes: c.wishes, images: [...images, ...ups].slice(0, 4), seen: mentions(S.book, c.name), photo: c.refs[0]?.image });
    try {
      const { sheet: next } = await job.run();
      c.prevSheet = c.sheet; c.sheet = next; for (const k of ['eyes', 'hair']) if (!c[k] && next.look[k]) c[k] = next.look[k].slice(0, 40);
      touch(); openId = c.id; drawPage(c, 'looks'); toast('Sheet ready. You can undo it from the menu.');
    } catch (e) { if (e.message !== 'cancelled') toast(e.message); }
  }

  return { el: root, show, back: () => (openId ? (closePage(), true) : false) };
}
