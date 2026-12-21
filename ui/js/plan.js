// Project planner: board, outline, story bible and goals.
import { extractBlocks } from './md.js';
import { h, ic, icon, iconBtn, btn, sheet, menu, toast, field, input, textarea, select, seg, fmt, uid, confirmSheet, bars } from './lib.js';
import { S, touch, chapter, bookWords, writtenToday, streak } from './state.js';
import { aiReady, ask } from './ai.js';

const COLS = [['idea', 'Ideas'], ['write', 'Writing'], ['revise', 'Revising'], ['done', 'Done']];
let tab = 'board';

export function planView(go, openChapter) {
  const root = h('div', { class: 'view' });
  const body = h('div', { class: 'scroll' });
  const draw = () => {
    const b = S.book;
    root.replaceChildren(
      h('div', { class: 'appbar' }, h('div', { class: 'title' }, 'Plan', h('small', {}, b.title))),
      h('div', { class: 'tabs-seg' }, seg([['board', 'Board'], ['outline', 'Outline'], ['bible', 'Story bible'], ['goals', 'Goals']], tab, v => { tab = v; draw(); })),
      body);
    ({ board, outline, bible, goals })[tab](body);
  };

  // --- board ---------------------------------------------------------------------
  function board(el) {
    const tasks = S.book.plan.tasks;
    el.replaceChildren(h('div', { class: 'board' }, COLS.map(([key, label]) => {
      const items = tasks.filter(t => t.status === key);
      return h('section', { class: 'col', 'aria-label': label },
        h('div', { class: 'row' }, h('b', { class: 'grow t-title-m' }, `${label} `, h('span', { class: 'muted' }, String(items.length))), iconBtn('add', `Add to ${label}`, () => taskSheet({ status: key }))),
        items.map(t => h('button', { class: 'task sl', onClick: () => taskSheet(t) }, h('b', {}, t.title), t.note && h('span', { class: 't-small muted' }, t.note),
          (t.chapterId || t.due) && h('span', { class: 't-label muted' }, [S.book.chapters.find(c => c.id === t.chapterId)?.title, t.due && 'Due ' + t.due].filter(Boolean).join(' · ')))),
        !items.length && h('p', { class: 't-small muted', style: { padding: '4px 4px 8px' } }, key === 'idea' ? 'Park scene ideas and what-ifs here.' : 'Nothing here yet.'));
    })));
  }
  function taskSheet(t) {
    const isNew = !t.id;
    const draft = { title: '', note: '', status: 'idea', chapterId: '', due: '', ...t };
    const title = input({ value: draft.title, placeholder: 'e.g. Foreshadow the betrayal' });
    const note = textarea({ value: draft.note, placeholder: 'Details' });
    const st = select(COLS, draft.status, v => draft.status = v);
    const chap = select([['', 'No chapter'], ...S.book.chapters.map(c => [c.id, c.title])], draft.chapterId || '', v => draft.chapterId = v);
    const due = input({ type: 'date', value: draft.due });
    sheet({ title: isNew ? 'New task' : 'Edit task', body: h('div', {}, field('Task', title), field('Notes', note), field('Status', st), field('Chapter', chap), field('Due', due)),
      actions: (close) => [!isNew && btn('Delete', async () => { S.book.plan.tasks = S.book.plan.tasks.filter(x => x.id !== t.id); touch(); close(); draw(); }, 'danger'), btn('Save', () => {
        if (!title.value.trim()) return toast('Give the task a name.');
        Object.assign(draft, { title: title.value.trim(), note: note.value.trim(), due: due.value });
        if (isNew) S.book.plan.tasks.push({ ...draft, id: uid() }); else Object.assign(t, draft);
        touch(); close(); draw();
      })] });
  }

  // --- outline ---------------------------------------------------------------------
  function outline(el) {
    const beats = S.book.plan.beats;
    const list = h('div', { class: 'stack', style: { padding: '0 16px 96px' } },
      h('div', { class: 'row wrap' }, btn('Add beat', () => beatSheet({}), 'tonal', 'add'), aiReady() && btn('Suggest next beats', suggestBeats, 'outlined', 'ai')),
      beats.length ? beats.map((bt, i) => {
        const ch = S.book.chapters.find(c => c.id === bt.chapterId);
        return h('div', { class: 'card outlined row', style: { alignItems: 'flex-start' } },
          h('b', { class: 't-title-m', style: { width: '28px', flex: 'none', fontFamily: 'var(--serif)', fontSize: '22px' } }, String(i + 1)),
          h('button', { class: 'grow', style: { textAlign: 'left' }, onClick: () => beatSheet(bt) }, h('b', {}, bt.title), bt.text && h('div', { class: 't-small muted' }, bt.text),
            ch && h('span', { class: 'chip', style: { marginTop: '8px' }, onClick: (e) => { e.stopPropagation(); openChapter(ch.id); } }, ic('write'), `${ch.title} · ${fmt(ch.words)} words`)),
          h('div', { class: 'row', style: { gap: 0, flexDirection: 'column' } }, iconBtn('up', 'Move up', () => { if (i) { [beats[i - 1], beats[i]] = [beats[i], beats[i - 1]]; touch(); draw(); } }), iconBtn('down', 'Move down', () => { if (i < beats.length - 1) { [beats[i + 1], beats[i]] = [beats[i], beats[i + 1]]; touch(); draw(); } })));
      }) : h('div', { class: 'empty' }, h('span', { html: '<div class="bars" style="width:44px;color:var(--on-var)"><i></i><i></i><i></i></div>' }), h('p', {}, 'Outline your story beat by beat. Link each beat to a chapter to track it as you write.')));
    el.replaceChildren(list);
  }
  function beatSheet(bt) {
    const isNew = !bt.id;
    const title = input({ value: bt.title || '', placeholder: 'e.g. The heist goes wrong' });
    const text = textarea({ value: bt.text || '', placeholder: 'What happens, and why it matters' });
    let chapterId = bt.chapterId || '';
    const chap = select([['', 'Not linked'], ...S.book.chapters.map(c => [c.id, c.title])], chapterId, v => chapterId = v);
    sheet({ title: isNew ? 'New beat' : 'Edit beat', body: h('div', {}, field('Beat', title), field('Details', text), field('Chapter', chap)),
      actions: (close) => [!isNew && btn('Delete', () => { S.book.plan.beats = S.book.plan.beats.filter(x => x.id !== bt.id); touch(); close(); draw(); }, 'danger'), btn('Save', () => {
        if (!title.value.trim()) return toast('Name the beat first.');
        const v = { title: title.value.trim(), text: text.value.trim(), chapterId };
        if (isNew) S.book.plan.beats.push({ id: uid(), ...v }); else Object.assign(bt, v);
        touch(); close(); draw();
      })] });
  }
  async function suggestBeats() {
    toast('Thinking…');
    try {
      const last = S.book.chapters.map(c => c.text || '').join('\n').slice(-3000);
      const r = await ask('chat', { messages: [{ role: 'user', content: 'Suggest 5 possible next plot beats for this story. One per line, format "Title: one sentence". No numbering, no extra commentary.' }], before: last, edit_mode: 'off' });
      const lines = extractBlocks(r.text).text.split('\n').map(l => l.replace(/^[\s\-*\d.)]+/, '').trim()).filter(l => l.includes(':')).slice(0, 6);
      sheet({ title: 'Suggested beats', body: h('div', { class: 'list' }, lines.map(l => h('button', { class: 'li sl', onClick: () => { const [t, ...rest] = l.split(':'); S.book.plan.beats.push({ id: uid(), title: t.replace(/\*+/g, '').trim(), text: rest.join(':').trim(), chapterId: '' }); touch(); draw(); toast('Beat added.'); } }, h('span', { class: 'grow' }, l)))), actions: (close) => [btn('Done', close, 'text')] });
    } catch (e) { toast(e.message); }
  }

  // --- story bible -------------------------------------------------------------------
  function bible(el) {
    const B = S.book.bible;
    const status = (c) => c.status && c.status !== 'Alive' ? ` · ${c.status}` : '';
    el.replaceChildren(h('div', { class: 'stack', style: { padding: '0 16px 96px' } },
      h('p', { class: 't-small muted' }, 'Everything here feeds the assistant and the continuity checks. Character names are also never flagged as misspellings.'),
      h('div', { class: 'row' }, h('b', { class: 'grow t-title-m' }, 'Characters'), btn('Add', () => castSheet({}), 'tonal', 'add')),
      B.cast.length ? h('div', { class: 'card outlined list' }, B.cast.map(c => h('button', { class: 'li sl', onClick: () => castSheet(c) }, h('span', { class: 'lead', html: icon('person') }), h('span', { class: 'grow' }, c.name, h('div', { class: 'sub' }, [c.role, c.eyes && c.eyes + ' eyes', c.hair && c.hair + ' hair'].filter(Boolean).join(' · ') + status(c)))))) : h('p', { class: 't-small muted' }, 'No characters yet.'),
      h('div', { class: 'row' }, h('b', { class: 'grow t-title-m' }, 'Places'), btn('Add', () => placeSheet({}), 'tonal', 'add')),
      B.places.length ? h('div', { class: 'card outlined list' }, B.places.map(p => h('button', { class: 'li sl', onClick: () => placeSheet(p) }, h('span', { class: 'grow' }, p.name, h('div', { class: 'sub' }, p.notes || ''))))) : h('p', { class: 't-small muted' }, 'No places yet.'),
      h('b', { class: 't-title-m' }, 'World rules'),
      field('Magic, tech, politics, timeline', textarea({ value: B.lore, placeholder: 'e.g. Magic always costs a memory. The war ended 20 years ago.', onInput: e => { B.lore = e.target.value; touch(); } }))));
  }
  function castSheet(c) {
    const isNew = !c.id;
    const f = { name: '', aliases: '', role: '', age: '', eyes: '', hair: '', status: 'Alive', notes: '', ...c };
    const inp = (k, label, ph) => field(label, input({ value: f[k], placeholder: ph || '', onInput: e => f[k] = e.target.value }));
    sheet({ title: isNew ? 'New character' : f.name, body: h('div', {}, inp('name', 'Name'), inp('aliases', 'Other names (comma separated)', 'Mira, Lady Voss'), inp('role', 'Role', 'Protagonist'),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, inp('age', 'Age')), h('div', { class: 'grow' }, field('Status', select([['Alive', 'Alive'], ['Dead', 'Dead'], ['Unknown', 'Unknown']], f.status, v => f.status = v)))),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, inp('eyes', 'Eye colour', 'green')), h('div', { class: 'grow' }, inp('hair', 'Hair colour', 'black'))),
      field('Notes', textarea({ value: f.notes, placeholder: 'Personality, secrets, voice', onInput: e => f.notes = e.target.value }))),
      actions: (close) => [!isNew && btn('Delete', async () => { S.book.bible.cast = S.book.bible.cast.filter(x => x.id !== c.id); touch(); close(); draw(); }, 'danger'), btn('Save', () => {
        if (!f.name.trim()) return toast('Add a name.');
        if (isNew) S.book.bible.cast.push({ ...f, id: uid(), name: f.name.trim() }); else Object.assign(c, f, { name: f.name.trim() });
        touch(); close(); draw();
      })] });
  }
  function placeSheet(p) {
    const isNew = !p.id; const f = { name: '', notes: '', ...p };
    sheet({ title: isNew ? 'New place' : f.name, body: h('div', {}, field('Name', input({ value: f.name, onInput: e => f.name = e.target.value })), field('Notes', textarea({ value: f.notes, onInput: e => f.notes = e.target.value }))),
      actions: (close) => [!isNew && btn('Delete', () => { S.book.bible.places = S.book.bible.places.filter(x => x.id !== p.id); touch(); close(); draw(); }, 'danger'), btn('Save', () => {
        if (!f.name.trim()) return toast('Add a name.');
        if (isNew) S.book.bible.places.push({ ...f, id: uid() }); else Object.assign(p, f);
        touch(); close(); draw();
      })] });
  }

  // --- goals ----------------------------------------------------------------------------
  function goals(el) {
    const b = S.book, total = bookWords(b), goal = b.plan.goal.total || 80000;
    const day = S.settings.dailyGoal || 500, today = writtenToday();
    const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10); const e = b.log[d]; return { d, n: e ? Math.max(0, e.end - e.start) : 0 }; });
    const max = Math.max(day, ...days.map(x => x.n), 1);
    el.replaceChildren(h('div', { class: 'stack', style: { padding: '0 16px 96px' } },
      h('div', { class: 'row' }, h('div', { class: 'stat' }, h('b', {}, fmt(total)), h('span', { class: 't-small muted' }, 'words in book')), h('div', { class: 'stat' }, h('b', {}, fmt(today)), h('span', { class: 't-small muted' }, `of ${fmt(day)} today`)), h('div', { class: 'stat' }, h('b', {}, String(streak(b))), h('span', { class: 't-small muted' }, 'day streak'))),
      h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Book goal'), h('span', { class: 't-small muted' }, `${Math.min(100, Math.round(total / goal * 100))}%`)), h('div', { class: 'progress', style: { margin: '10px 0' } }, h('i', { style: { width: Math.min(100, total / goal * 100) + '%' } })),
        field('Target words', input({ type: 'number', inputmode: 'numeric', value: goal, onChange: e => { b.plan.goal.total = Math.max(1000, +e.target.value || 80000); touch(); draw(); } }))),
      h('div', { class: 'card' }, h('b', {}, 'Last 14 days'), h('div', { class: 'row', style: { alignItems: 'flex-end', height: '110px', gap: '4px', margin: '12px 0 20px' } }, days.map(x => h('div', { class: 'grow', title: `${x.d}: ${x.n} words`, style: { height: Math.max(3, x.n / max * 100) + 'px', background: x.n >= day ? 'var(--primary)' : 'var(--outline)', borderRadius: '3px 3px 0 0' } }))),
        field('Daily goal (words)', input({ type: 'number', inputmode: 'numeric', value: day, onChange: e => { S.settings.dailyGoal = Math.max(50, +e.target.value || 500); import('./state.js').then(m => m.saveSettings()); draw(); } }))),
      h('div', { class: 'card outlined list' }, b.chapters.map(c => h('button', { class: 'li sl', onClick: () => openChapter(c.id) }, h('span', { class: 'grow' }, c.title, h('div', { class: 'progress', style: { marginTop: '6px' } }, h('i', { style: { width: Math.min(100, (c.words || 0) / Math.max(...b.chapters.map(x => x.words || 0), 1) * 100) + '%' } }))), h('span', { class: 'muted t-small' }, fmt(c.words)))))));
  }
  return { el: root, show: draw };
}
