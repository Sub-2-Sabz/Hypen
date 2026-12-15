// Project planner: overview + goals, beat board, characters, world, tasks.
import { S, saveProject } from './store.js';
import { h, ic, uid, debounce, toast } from './ui.js';
import { aiReady, outlineFromSynopsis } from './ai.js';

const save = debounce(() => saveProject(), 500);
const pl = () => S.project.planner;
const dayKey = (d) => d.toISOString().slice(0, 10);

function area(value, ph, set, rows = 3) {
  const t = h('textarea', { class: 'in', rows, placeholder: ph });
  t.value = value || '';
  const fit = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  t.addEventListener('input', () => { set(t.value); fit(); save(); });
  queueMicrotask(fit);
  return t;
}
function line(value, ph, set) {
  const i = h('input', { class: 'in', placeholder: ph, value });
  i.addEventListener('input', () => { set(i.value); save(); });
  return i;
}

function overview() {
  const p = pl();
  const total = S.project.chapters.reduce((a, c) => a + (c.words || 0), 0);
  const todayWords = p.stats[dayKey(new Date())] || 0;
  const bar = (label, v, max) => h('div', { class: 'goal' },
    h('div', { class: 'goal-h' }, h('span', {}, label), h('b', {}, `${v.toLocaleString()} / ${max.toLocaleString()}`)),
    h('md-linear-progress', { value: Math.min(1, v / (max || 1)) }));
  const days = [...Array(14)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (13 - i)); return [d, p.stats[dayKey(d)] || 0]; });
  const peak = Math.max(p.goalDaily, ...days.map((d) => d[1]), 1);
  const num = (k, label) => h('label', { class: 'num' }, label, (() => { const i = h('input', { class: 'in', type: 'number', min: 0, value: p[k] }); i.oninput = () => { p[k] = +i.value || 0; save(); }; return i; })());

  return h('div', { class: 'plan-col' },
    h('h3', {}, 'Synopsis'),
    area(p.synopsis, 'What is this book about? The AI uses this to keep your story consistent.', (v) => (p.synopsis = v), 6),
    h('h3', {}, 'Goals'),
    h('div', { class: 'row' }, num('goalDaily', 'Words per day'), num('goalTotal', 'Book length goal')),
    bar('Today', todayWords, p.goalDaily), bar('Manuscript', total, p.goalTotal),
    h('h3', {}, 'Last 14 days'),
    h('div', { class: 'spark' }, days.map(([d, n]) => h('div', { class: 'spark-c', title: `${dayKey(d)}: ${n} words` },
      h('div', { class: 'spark-b' + (n >= p.goalDaily ? ' hit' : ''), style: `height:${Math.round((n / peak) * 100)}%` })))));
}

const COLS = [['idea', 'Ideas'], ['draft', 'Drafting'], ['done', 'Done']];
function outline(rerender) {
  const p = pl();
  const add = line('', 'Add a plot beat and press Enter', () => {});
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter' && add.value.trim()) { p.beats.push({ id: uid(), text: add.value.trim(), status: 'idea' }); save(); rerender(); } });
  const gen = h('md-outlined-button', { onClick: async () => {
    if (!aiReady()) return toast('Add an API key in Settings → AI');
    if (!p.synopsis.trim()) return toast('Write a synopsis first');
    gen.disabled = true;
    try { (await outlineFromSynopsis(p.synopsis)).forEach((t) => p.beats.push({ id: uid(), text: t, status: 'idea' })); save(); rerender(); }
    catch (e) { toast(String(e).slice(0, 140)); }
    gen.disabled = false;
  } }, ic('auto_awesome'), 'Outline from synopsis');
  const move = (b, d) => { const i = COLS.findIndex((c) => c[0] === b.status) + d; if (COLS[i]) { b.status = COLS[i][0]; save(); rerender(); } };
  return h('div', {},
    h('div', { class: 'row' }, add, gen),
    h('div', { class: 'board' }, COLS.map(([k, label]) => h('section', { class: 'col' }, h('h4', {}, label, h('span', { class: 'count' }, p.beats.filter((b) => b.status === k).length)),
      p.beats.filter((b) => b.status === k).map((b) => h('div', { class: 'beat' },
        area(b.text, 'Beat', (v) => (b.text = v), 2),
        h('div', { class: 'beat-a' },
          h('button', { class: 'tb', title: 'Move back', onClick: () => move(b, -1) }, ic('chevron_left')),
          h('button', { class: 'tb', title: 'Move forward', onClick: () => move(b, 1) }, ic('chevron_right')),
          h('span', { class: 'grow' }),
          h('button', { class: 'tb', title: 'Delete', onClick: () => { p.beats = p.beats.filter((x) => x !== b); save(); rerender(); } }, ic('delete')))))))));
}

function cards(key, rerender, { roles = false, noun }) {
  const list = pl()[key];
  return h('div', {},
    h('div', { class: 'row' }, h('md-filled-tonal-button', { onClick: () => { list.push({ id: uid(), name: '', role: '', notes: '' }); save(); rerender(); } }, ic('add'), `New ${noun}`)),
    h('div', { class: 'cardgrid' }, list.map((c) => h('div', { class: 'card' },
      h('div', { class: 'row' }, line(c.name, 'Name', (v) => (c.name = v)), roles && line(c.role, 'Role', (v) => (c.role = v)),
        h('button', { class: 'tb', title: 'Delete', onClick: () => { pl()[key] = list.filter((x) => x !== c); save(); rerender(); } }, ic('delete'))),
      area(c.notes, 'Notes: looks, traits, history, rules, secrets…', (v) => (c.notes = v), 4)))));
}

function tasks(rerender) {
  const p = pl();
  const add = line('', 'Add a task and press Enter', () => {});
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter' && add.value.trim()) { p.tasks.push({ id: uid(), text: add.value.trim(), done: false }); save(); rerender(); } });
  return h('div', { class: 'plan-col' }, add, p.tasks.map((t) => h('div', { class: 'task' + (t.done ? ' done' : '') },
    h('md-checkbox', { checked: t.done, onChange: (e) => { t.done = e.target.checked; save(); rerender(); } }),
    line(t.text, 'Task', (v) => (t.text = v)),
    h('button', { class: 'tb', title: 'Delete', onClick: () => { p.tasks = p.tasks.filter((x) => x !== t); save(); rerender(); } }, ic('delete')))));
}

export function plannerView() {
  const TABS = [['overview', 'Overview'], ['outline', 'Outline'], ['characters', 'Characters'], ['world', 'World'], ['tasks', 'Tasks']];
  let tab = 'overview';
  const body = h('div', { class: 'plan-body' });
  const draw = () => {
    body.replaceChildren(({
      overview: () => overview(),
      outline: () => outline(draw),
      characters: () => cards('characters', draw, { roles: true, noun: 'character' }),
      world: () => cards('world', draw, { noun: 'entry' }),
      tasks: () => tasks(draw),
    })[tab]());
  };
  const tabs = h('md-tabs', {}, TABS.map(([k, l]) => h('md-primary-tab', { onClick: () => { tab = k; draw(); }, active: k === tab }, l)));
  draw();
  return h('div', { class: 'plan' }, tabs, body);
}
