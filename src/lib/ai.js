// The assistant: live ghost text, live story checks, selection tools and chat.
// Everything goes through one `ask()` so any provider works the same way.
import { invoke } from './ipc.js';
import { S, on, saveProject, chapter } from './store.js';
import { setGhost } from './editor.js';
import { h, ic, iconBtn, toast } from './ui.js';

const cut = (s, n) => (s || '').slice(0, n);

export function aiReady() {
  const a = S.settings.ai;
  return !!(a.key || a.provider === 'custom');
}

export async function ask(system, user, max = 600) {
  const a = S.settings.ai;
  return invoke('ai_complete', { req: { provider: a.provider, model: a.model, api_key: a.key, base_url: a.baseUrl, system, user, max_tokens: max } });
}

function context() {
  const p = S.project, pl = p.planner;
  const out = [`Novel: ${p.title}`];
  if (pl.synopsis) out.push(`Synopsis: ${cut(pl.synopsis, 700)}`);
  if (pl.characters.length) out.push('Characters:\n' + pl.characters.slice(0, 14).map((c) => `- ${c.name}${c.role ? ` (${c.role})` : ''}: ${cut(c.notes, 220)}`).join('\n'));
  if (pl.world.length) out.push('World & rules:\n' + pl.world.slice(0, 10).map((w) => `- ${w.name}: ${cut(w.notes, 200)}`).join('\n'));
  const beats = pl.beats.filter((b) => b.status !== 'done').slice(0, 10);
  if (beats.length) out.push('Planned beats:\n' + beats.map((b) => `- ${cut(b.text, 160)}`).join('\n'));
  const sums = p.chapters.filter((c) => c.summary && c.id !== S.chapterId).slice(-15);
  if (sums.length) out.push('Earlier chapters:\n' + sums.map((c) => `- ${c.title}: ${cut(c.summary, 320)}`).join('\n'));
  return out.join('\n\n');
}

const GHOST_SYS = 'You are a co-writer inside a novel editor. Continue the text exactly where it stops, matching the author\'s voice, tense and point of view. Write at most two sentences (under 40 words). Output only the continuation: no quotes, no commentary, no repeating the last words.';
const CHECK_SYS = 'You are a meticulous continuity editor for a novel in progress. Read the chapter text against the story notes and report only real problems: plot holes, continuity slips (names, ages, places, objects, injuries), characters acting against their established traits, timeline or logic errors, and clear grammar or typo mistakes. Reply with ONLY a JSON array (max 5 items) of {"type": "plot_hole|continuity|character|timeline|logic|grammar", "quote": "exact snippet from the chapter, under 80 chars", "message": "one short sentence", "fix": "optional replacement for the quote, grammar and typo issues only"}. Reply [] if you find nothing.';
const CHAT_SYS = 'You are a sharp, warm writing partner embedded in a novelist\'s editor. Be concrete and brief. When you propose prose, write it in the author\'s voice.';
const TOOLS = {
  tighten: ['Tighten', 'Rewrite the passage so it is tighter and punchier. Keep meaning, voice and tense. Output only the rewritten passage.'],
  expand: ['Expand', 'Expand the passage with richer sensory detail and interiority, keeping voice and tense. Output only the new passage.'],
  show: ["Show, don't tell", 'Rewrite the passage to show through action, detail and subtext instead of stating feelings. Output only the new passage.'],
  grammar: ['Fix grammar', 'Correct spelling, grammar and punctuation without changing style or word choice more than needed. Output only the corrected passage.'],
  dialogue: ['Sharpen dialogue', 'Rewrite the dialogue so each speaker sounds distinct and natural; trim filler. Output only the new passage.'],
};

function locate(ed, quote) {
  const q = (quote || '').trim();
  if (q.length < 3) return null;
  let hit = null;
  ed.state.doc.descendants((n, pos) => {
    if (hit || !n.isText) return;
    const i = n.text.indexOf(q);
    if (i >= 0) hit = { from: pos + i, to: pos + i + q.length };
  });
  return hit;
}

const parseIssues = (txt) => {
  const m = txt.match(/\[[\s\S]*\]/);
  if (!m) return [];
  try { return JSON.parse(m[0]).filter((x) => x && x.message).slice(0, 5); } catch { return []; }
};

export function aiPanel(ed) {
  const dismissed = new Set();
  let issues = [];
  let lastChecked = '';
  let busy = 0;
  let ghostId = 0, checkId = 0;

  const status = h('span', { class: 'ai-status' });
  const setStatus = (t) => { status.textContent = t; };
  const list = h('div', { class: 'ai-issues' });
  const results = h('div', { class: 'ai-results' });
  const chatLog = h('div', { class: 'ai-chat' });
  const chatIn = h('textarea', { class: 'ai-input', rows: 2, placeholder: 'Ask anything about your story…' });

  const wrap = async (label, fn) => {
    if (!aiReady()) { toast('Add an API key in Settings → AI'); return null; }
    busy++; setStatus(label);
    try { return await fn(); }
    catch (e) { setStatus('AI error'); toast(String(e).slice(0, 160)); return null; }
    finally { busy--; if (!busy) setStatus(''); }
  };

  // ----- live: ghost text -----
  const tail = () => { const { to } = ed.state.selection; return ed.state.doc.textBetween(0, to, '\n\n', '\n'); };
  const runGhost = async () => {
    const a = S.settings.ai;
    if (!a.ghost || !aiReady() || !S.project || !ed.isFocused) return;
    const { empty, $to } = ed.state.selection;
    if (!empty || $to.parentOffset !== $to.parent.content.size) return; // only at end of a paragraph
    const text = tail();
    if (text.length < 30) return;
    const id = ++ghostId, doc = ed.state.doc;
    const out = await ask(GHOST_SYS, `${context()}\n\n---\nContinue directly after this text:\n${text.slice(-1400)}`, 90).catch(() => null);
    if (id !== ghostId || ed.state.doc !== doc || !out) return; // user kept typing
    setGhost(ed, (/^[\s.,;:!?'"”’)]/.test(out) || /\s$/.test(text) ? '' : ' ') + out.replace(/^["“]|["”]$/g, ''));
  };

  // ----- live: story check -----
  const render = () => {
    list.replaceChildren();
    const shown = issues.filter((i) => !dismissed.has(i.type + i.quote));
    if (!shown.length) { list.append(h('p', { class: 'muted' }, aiReady() ? 'No warnings. Keep writing.' : 'Add an API key in Settings to switch on live suggestions and warnings.')); return; }
    for (const i of shown) {
      const hit = locate(ed, i.quote);
      list.append(h('div', { class: `issue ${i.type}` },
        h('div', { class: 'issue-h' }, ic(i.type === 'grammar' ? 'spellcheck' : 'warning'), h('b', {}, i.type.replace('_', ' '))),
        h('p', {}, i.message),
        i.quote && h('blockquote', {}, `“${i.quote}”`),
        h('div', { class: 'issue-a' },
          hit && h('md-text-button', { onClick: () => { ed.chain().focus().setTextSelection(hit).scrollIntoView().run(); } }, 'Show'),
          hit && i.fix && h('md-text-button', { onClick: () => { ed.chain().focus().insertContentAt(hit, i.fix).run(); dismissed.add(i.type + i.quote); render(); } }, 'Apply fix'),
          h('md-text-button', { onClick: () => { dismissed.add(i.type + i.quote); render(); } }, 'Dismiss'))));
    }
  };

  const runCheck = async (force = false) => {
    const a = S.settings.ai;
    if (!S.project || !aiReady() || (!a.check && !force)) return;
    const text = ed.getText({ blockSeparator: '\n\n' });
    if (text.length < 200) return;
    if (!force && Math.abs(text.length - lastChecked.length) < 120) return;
    lastChecked = text;
    const id = ++checkId;
    const out = await wrap('Checking story…', () => ask(CHECK_SYS, `${context()}\n\n=== CURRENT CHAPTER: ${chapter()?.title} ===\n${text.slice(-7000)}`, 700));
    if (id !== checkId || out == null) return;
    issues = parseIssues(out);
    render();
  };

  // ----- timers -----
  let tg, tc;
  const onType = () => {
    ghostId++; // cancel any in-flight suggestion
    clearTimeout(tg); clearTimeout(tc);
    const ms = Math.max(600, S.settings.ai.idleMs || 1400);
    tg = setTimeout(runGhost, ms);
    tc = setTimeout(() => runCheck(false), Math.max(5000, ms * 4));
  };
  ed.on('update', onType);
  const off = on('chapter', () => { issues = []; lastChecked = ''; dismissed.clear(); render(); });

  // ----- selection tools / chat -----
  const selected = () => { const { from, to, empty } = ed.state.selection; return empty ? null : { from, to, text: ed.state.doc.textBetween(from, to, '\n') }; };
  const card = (title, text, sel) => {
    const c = h('div', { class: 'result' },
      h('b', {}, title), h('p', {}, text),
      h('div', { class: 'issue-a' },
        sel && h('md-text-button', { onClick: () => { ed.chain().focus().insertContentAt({ from: sel.from, to: sel.to }, text).run(); c.remove(); } }, 'Replace'),
        h('md-text-button', { onClick: () => { const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;'); ed.chain().focus().insertContentAt(sel ? sel.to : ed.state.selection.to, sel ? `<p>${esc}</p>` : esc).run(); c.remove(); } }, sel ? 'Insert after' : 'Insert'),
        h('md-text-button', { onClick: () => { navigator.clipboard?.writeText(text); toast('Copied'); } }, 'Copy'),
        h('md-text-button', { onClick: () => c.remove() }, 'Discard')));
    results.prepend(c);
  };
  const runTool = async (k) => {
    const sel = selected();
    if (!sel) return toast('Select some text first');
    const out = await wrap(`${TOOLS[k][0]}…`, () => ask(TOOLS[k][1], `${context()}\n\nPassage:\n${sel.text}`, 900));
    if (out) card(TOOLS[k][0], out, sel);
  };
  const runContinue = async () => {
    const out = await wrap('Writing…', () => ask('You are a co-writer. Continue the story for about 150 words in the author\'s exact voice, tense and POV. Output only the new prose.', `${context()}\n\nText so far (end):\n${tail().slice(-2500)}`, 500));
    if (out) card('Continue', out, null);
  };
  const runSummary = async () => {
    const out = await wrap('Summarizing…', () => ask('Summarize this chapter in 3-4 sentences: events, who is where, key facts established, open threads. Plain prose.', ed.getText({ blockSeparator: '\n\n' }).slice(-9000), 220));
    if (out) { chapter().summary = out; saveProject(); toast('Chapter summary saved for the AI to remember'); }
  };
  const send = async () => {
    const q = chatIn.value.trim();
    if (!q) return;
    chatIn.value = '';
    chatLog.append(h('div', { class: 'msg me' }, q));
    const hist = [...chatLog.querySelectorAll('.msg')].slice(-7, -1).map((m) => `${m.classList.contains('me') ? 'Author' : 'Assistant'}: ${m.textContent}`).join('\n');
    const out = await wrap('Thinking…', () => ask(CHAT_SYS, `${context()}\n\nChapter so far (end):\n${tail().slice(-2500)}\n\n${hist}\nAuthor: ${q}`, 900));
    if (out) { chatLog.append(h('div', { class: 'msg ai' }, out)); chatLog.scrollTop = 1e9; }
  };
  chatIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });

  const flag = (k, label) => {
    const b = h('button', { class: 'chip' + (S.settings.ai[k] ? ' on' : ''), onClick: () => { S.settings.ai[k] = !S.settings.ai[k]; b.classList.toggle('on', S.settings.ai[k]); invoke('store_put', { col: 'settings', id: 'main', value: S.settings }); } }, label);
    return b;
  };

  const panel = h('aside', { class: 'ai' },
    h('div', { class: 'ai-head' }, ic('auto_awesome'), h('b', {}, 'Assistant'), status, h('span', { class: 'grow' }), iconBtn('close', 'Close', () => document.body.classList.remove('ai-open'), { class: 'only-small' })),
    h('div', { class: 'chips' }, flag('ghost', 'Suggest as I type'), flag('check', 'Watch for mistakes'),
      h('button', { class: 'chip', onClick: () => runCheck(true) }, 'Check now')),
    h('div', { class: 'ai-scroll' },
      h('h4', {}, 'Warnings'), list,
      h('h4', {}, 'Tools'),
      h('div', { class: 'chips wrap' }, Object.keys(TOOLS).map((k) => h('button', { class: 'chip', onClick: () => runTool(k) }, TOOLS[k][0])),
        h('button', { class: 'chip', onClick: runContinue }, 'Continue story'),
        h('button', { class: 'chip', onClick: runSummary, title: 'Lets the AI remember this chapter when checking later ones' }, 'Remember chapter')),
      results, h('h4', {}, 'Chat'), chatLog),
    h('div', { class: 'ai-send' }, chatIn, iconBtn('send', 'Send', send)));
  render();
  panel.cleanup = () => { off(); clearTimeout(tg); clearTimeout(tc); };
  return panel;
}

// Used by the planner: turn a synopsis into beats.
export async function outlineFromSynopsis(synopsis, n = 12) {
  const out = await ask('You are a story structure expert. Return ONLY a JSON array of strings: concise plot beats in order, one sentence each.', `Novel: ${S.project.title}\nSynopsis: ${synopsis}\nGive ${n} beats.`, 1200);
  const m = out.match(/\[[\s\S]*\]/);
  return m ? JSON.parse(m[0]).map(String) : [];
}
