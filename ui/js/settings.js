// Settings: appearance, autocorrect, AI, dictionary.
import { suggestPanel } from './suggest.js';
import { themePanel, themeName } from './theme.js';
import { ask } from './ai.js';
import { h, ic, icon, iconBtn, btn, sheet, toast, field, input, textarea, select, seg, switchRow, fmt } from './lib.js';
import { TONES, LENGTHS, INITIATIVE, EDIT_MODES } from './aictx.js';
import { S, saveSettings } from './state.js';
import { PRESETS, presetOf, applyPreset, listModels } from './providers.js';
import { typographyPanel } from './typography.js';
import { learnedSheet, snippetsSheet } from './learnpanel.js';
import { pushBack } from './back.js';
import { whatsNewSheet } from './changelog.js';
import { saveFile, pickFile } from './bridge.js';
import { kvAll, kvSet } from './store.js';
import { stack } from './fonts.js';

import { upd, repoOf, latest, checkForUpdate, updateSheet, updateLabel, cleanRepo } from './updater.js';
import { VERSION } from './version.js';
import { memoryStatus, refreshMemory } from './bookmem.js';


/** Version, update check and where updates come from. */
function updateCard(set) {
  const u = upd();
  const status = h('div', { class: 't-small muted' }, updateLabel());
  const paint = () => { status.textContent = updateLabel(); };
  return h('div', { class: 'stack', style: { padding: '0 16px 8px' } },
    h('div', { class: 'row', style: { alignItems: 'center' } },
      h('div', { class: 'grow' }, h('b', {}, `HyPen ${VERSION}`), status),
      btn(latest.info?.found ? 'Update' : 'Check', async () => { if (latest.info?.found) return updateSheet(); await checkForUpdate(); paint(); if (latest.info?.found) updateSheet(); else if (!latest.error) toast('You are up to date.'); }, latest.info?.found ? '' : 'tonal')),
    switchRow('Check automatically', 'Looks for a new version when the app opens', u.auto !== false, v => set('update.auto', v)),
    field('Where updates come from', input({ value: u.repo || repoOf(), placeholder: 'owner/repository', autocapitalize: 'off', autocomplete: 'off', onChange: e => { const r = cleanRepo(e.target.value); e.target.value = r; set('update.repo', r); } })),
    field('GitHub access token (only for a private repository)', input({ type: 'password', value: u.token, autocomplete: 'off', autocapitalize: 'off', placeholder: 'Leave empty for a public repository', onChange: e => set('update.token', e.target.value.trim()) })));
}

/** Shows how much of the open book the AI has read, and lets the writer refresh it. */
function memoryCard() {
  const status = h('p', { class: 't-small muted' });
  const bar = h('div', { class: 'mem-bar' }, h('i'));
  const paint = (st = memoryStatus()) => {
    const pct = st.total ? Math.round((st.done / st.total) * 100) : 100;
    bar.firstChild.style.width = pct + '%';
    status.textContent = !S.book ? 'Open a book to see its memory.' : !st.total ? 'Chapters under 120 words are read as they are.' : st.stale ? `${st.done} of ${st.total} chapters summarised. ${st.stale} will update when you pause.` : `All ${st.total} chapters summarised. The AI can see the whole book.`;
  };
  paint();
  return h('div', { class: 'stack', style: { padding: '0 16px 8px' } },
    h('p', { class: 't-small muted' }, 'The AI keeps a short summary of every chapter and pulls up relevant passages from earlier chapters, so it knows your whole story while you write one scene.'),
    bar, status,
    h('div', { class: 'row wrap' },
      btn('Refresh now', async () => { if (!S.book) return; toast('Reading every chapter…'); const n = await refreshMemory({ force: true, onProgress: paint }); paint(); toast(n ? `Summarised ${n} chapter${n === 1 ? '' : 's'}.` : 'Nothing to summarise yet.'); }, 'tonal', 'refresh')));
}


/** A short line under each section on the Settings home. */
const dot = (s) => s.filter(Boolean).join(' · ');

export function settingsView(back) {
  const root = h('div', { class: 'view settings' });
  let page = null;            // id of the open section, or null for the list
  let unback = null;
  const set = (path, v) => { const k = path.split('.'); let o = S.settings; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; saveSettings(); };
  const L = () => {
    const s = S.settings, a = s.autocorrect, ai = s.ai, preset = presetOf(ai);
    const models = [...new Set([ai.model, ...(ai.fetched?.[preset] || []), ...PRESETS[preset].models].filter(Boolean))];
    const sw = (label, sub, path, val) => switchRow(label, sub, val, v => set(path, v));
    return { s, a, ai, preset, models, sw };
  };
  const pad = (...kids) => h('div', { style: { padding: '0 16px' }, class: 'stack' }, ...kids);
  const note = (t) => h('p', { class: 't-small muted' }, t);

  /* ---------- sections ---------- */
  const SECTIONS = [
    { id: 'look', title: 'Appearance', ico: 'palette', kw: 'theme colour color accent dark light mode corners cut font headings density spacing dock navigation labels shelf contrast bold animation motion haptics layout home recap',
      sub: () => dot([themeName(), `${S.settings.font || 'Book serif'}`]),
      render: () => { const { s } = L(); return [
        h('div', { style: { padding: '0 16px' } }, themePanel(() => {})),
        h('div', { class: 'sect' }, 'Page'),
        switchRow('White paper in dark mode', 'Like the logo: a bright page on black', s.paper === 'white', v => set('paper', v ? 'white' : 'match')),
        h('div', { class: 'sect' }, 'Text on the page'),
        h('div', { style: { padding: '0 16px' } }, typographyPanel())]; } },

    { id: 'write', title: 'Writing', ico: 'write', kw: 'autocorrect quotes dashes capitalize typos spacing grammar spelling style hints focus typewriter goal daily underline',
      sub: () => { const a = S.settings.autocorrect; return dot([a.typos && 'Autocorrect on', `Goal ${fmt(S.settings.dailyGoal || 0)} words`]); },
      render: () => { const { s, a, sw } = L(); return [
        h('div', { class: 'sect' }, 'Autocorrect and format'),
        sw('Smart quotes', '“curly” quotes and apostrophes as you type', 'autocorrect.smart_quotes', a.smart_quotes),
        sw('Dashes and ellipses', '-- becomes —, ... becomes …', 'autocorrect.dashes', a.dashes),
        sw('Capitalize sentences', 'Also fixes a lowercase “i”', 'autocorrect.capitalize', a.capitalize),
        sw('Fix common typos', 'teh → the, dont → don’t, stoped → stopped, and about 950 more', 'autocorrect.typos', a.typos),
        sw('Tidy spacing', 'Double spaces and spaces before punctuation', 'autocorrect.spacing', a.spacing),
        sw('Smart grammar fixes', 'a apple → an apple, “the the” → “the”, THe → The, monday → Monday', 'autocorrect.grammar', a.grammar),
        sw('Aggressive spelling fixes', 'Also correct near-misses when there is one clear answer. May touch invented words.', 'autocorrect.aggressive', a.aggressive),
        sw('Learn from my fixes', 'Remember fixes you pick twice and words you undo', 'tapFix', s.tapFix),
        btn('What autocorrect learned', learnedSheet, 'outlined', 'brain'),
        btn('Snippets (;sb, ;em…)', snippetsSheet, 'outlined', 'bolt'),
        sw('Underline misspellings', null, 'spell', s.spell),
        sw('Style hints', 'Repeated words, filler, long sentences, dialogue tags', 'style', s.style),
        h('div', { class: 'sect' }, 'Focus'),
        pad(note('Soften everything except the paragraph you are in.'), seg([['off', 'Off'], ['paragraph', 'Paragraph']], s.focus || 'off', v => { set('focus', v); }),),
        switchRow('Typewriter scrolling', 'Keep the line you are writing near the middle of the screen', !!s.typewriter, v => set('typewriter', v)),
        h('div', { class: 'sect' }, 'Goals'),
        pad(field('Daily goal (words)', input({ type: 'number', inputmode: 'numeric', min: 0, step: 50, value: s.dailyGoal || 0, onChange: e => set('dailyGoal', Math.max(0, parseInt(e.target.value, 10) || 0)) })))]; } },

    { id: 'ai', title: 'AI assistant', ico: 'ai', kw: 'provider model key gemini openai anthropic claude ollama suggestions suggest memory story checks autofix edit permission',
      sub: () => { const { ai, preset } = L(); return dot([PRESETS[preset].label, ai.model]); },
      render: () => { const { s, a, ai, preset, models, sw } = L(); return [
        h('div', { class: 'sect' }, 'Connection'),
        h('div', { style: { padding: '0 16px' } },
          h('p', { class: 't-small muted' }, 'Bring your own key. It is stored only on this device and sent only to the provider you choose. Your text is sent to that provider to get suggestions.'),
          field('Provider', select(Object.entries(PRESETS).map(([k, p]) => [k, p.label]), preset, v => { applyPreset(ai, v); saveSettings(); draw(); })),
          field('Model', select(models.map(m => [m, m]), ai.model, v => { set('ai.model', v); draw(); })),
          field('Or type a model name', input({ value: models.includes(ai.model) ? '' : ai.model, placeholder: 'e.g. ' + (PRESETS[preset].models[0] || 'my-model'), autocapitalize: 'off', autocomplete: 'off', onChange: e => { if (e.target.value.trim()) { set('ai.model', e.target.value.trim()); draw(); } } })),
          field('API key', input({ type: 'password', value: ai.key, autocomplete: 'off', autocapitalize: 'off', onChange: e => set('ai.key', e.target.value.trim()) })),
          (preset === 'custom' || preset === 'ollama') && field('Base address', input({ value: ai.base_url, placeholder: 'https://example.com/v1', autocapitalize: 'off', onChange: e => set('ai.base_url', e.target.value.trim()) })),
          h('div', { class: 'row wrap', style: { padding: '8px 0' } },
            btn('Load my models', async () => { try { toast('Asking ' + PRESETS[preset].label + '…'); const l = await listModels(ai); if (!l.length) throw new Error('The service returned no models.'); (ai.fetched ||= {})[preset] = l; saveSettings(); draw(); toast(`${l.length} models loaded.`); } catch (e) { toast(e.message + ' Check the key and address.'); } }, 'outlined'),
            btn('Test connection', async () => { try { toast('Testing…'); const r = await ask('chat', { _silent: true, messages: [{ role: 'user', content: 'Reply with the single word: ready' }], max_tokens: 20 }); toast('Connected: ' + r.text.trim().slice(0, 40)); } catch (e) { toast(e.message); } }, 'tonal'))),
        h('div', { style: { padding: '0 16px 8px' } }, suggestPanel(() => {})),
        sw('Book memory', 'Let the AI read a summary of every chapter, not only the open one', 'ai.memory', ai.memory !== false),
        sw('Live story checks', 'Underline plot holes and contradictions as you write', 'ai.check', ai.check),
        sw('Auto-fix with undo', 'Polish each finished sentence. One tap undoes it.', 'ai.autofix', ai.autofix),
        h('div', { class: 'sect' }, 'AI editing'),
        h('div', { style: { padding: '0 16px' } }, h('p', { class: 't-small muted', style: { marginBottom: '10px' } }, 'Whether the chat and the Brainstormer may change your chapters, details and books. Every change is saved to Version history first.'),
          seg(EDIT_MODES, ai.edit || 'off', v => set('ai.edit', v))),
        h('div', { class: 'sect' }, 'Book memory'),
        memoryCard()]; } },

    { id: 'you', title: 'You and your AI', ico: 'people', kw: 'persona name tone length dialect spelling instructions pen name author profile',
      sub: () => dot([S.settings.persona.name || S.settings.author || 'Tell the AI about you']),
      render: () => { const { s } = L(); return [
        h('div', { style: { padding: '0 16px' }, class: 'stack' },
          h('p', { class: 't-small muted' }, 'The AI reads this in every chat and suggestion, so it works the way you do.'),
          field('Your name', input({ value: s.persona.name, placeholder: 'What should it call you?', onChange: e => set('persona.name', e.target.value.trim()) })),
          field('About you and your writing', textarea({ rows: 3, value: s.persona.about, placeholder: 'e.g. I write LitRPG with dry humour. Readers are mostly teenagers.', onChange: e => set('persona.about', e.target.value.trim()) })),
          field('Tone', select(TONES, s.persona.tone, v => set('persona.tone', v))),
          field('Reply length', select(LENGTHS, s.persona.length, v => set('persona.length', v))),
          field('When something is unclear', select(INITIATIVE, s.persona.initiative, v => set('persona.initiative', v))),
          field('Spelling in what it writes', seg([['auto', 'Match book'], ['us', 'US'], ['uk', 'UK']], s.persona.dialect, v => set('persona.dialect', v))),
          field('Content', select([['any', 'No preference'], ['clean', 'Keep it clean'], ['mature', 'Mature themes are fine']], s.persona.rating, v => set('persona.rating', v))),
          field('Standing instructions', textarea({ rows: 3, value: s.persona.notes, placeholder: 'e.g. Never use the word “suddenly”. Keep dialogue punchy.', onChange: e => set('persona.notes', e.target.value.trim()) }))),
        h('div', { class: 'sect' }, 'Profile'),
        h('div', { style: { padding: '0 16px' } }, field('Pen name', input({ value: s.author, placeholder: 'Used for new books', onChange: e => set('author', e.target.value.trim()) }))),]; } },

    { id: 'cowrite', title: 'Co-writing', ico: 'link', kw: 'collaborate sync friends invite code p2p peer relay server stun turn network name',
      sub: () => { const i = (S.settings.p2p?.mode) || 'default'; return i === 'lan' ? 'Same network only' : i === 'custom' ? 'Custom servers' : 'Direct links, no server'; },
      render: () => { const { s } = L(); const p2p = (s.p2p ||= { mode: 'default', ice: '' });
        const setIce = (mode, text) => { p2p.mode = mode; p2p.ice = mode === 'lan' ? 'none' : mode === 'custom' ? (text ?? p2p.ice) : ''; saveSettings(); draw(); };
        return [
        pad(note('Co-writing connects devices directly, so nothing is stored on a server. Invite a friend from a chapter’s ⋯ menu → Co-write.'),
          field('Your name in a shared chapter', input({ value: s.collabName || '', placeholder: 'Shown next to your cursor', onChange: e => set('collabName', e.target.value.trim()) })),
          field('Default relay server (optional)', input({ value: s.relayUrl || '', placeholder: 'https://relay.example.com', inputmode: 'url', autocapitalize: 'off', onChange: e => set('relayUrl', e.target.value.trim()) }))),
        h('div', { class: 'sect' }, 'Connection helpers'),
        pad(note('Two devices behind home routers need a little help finding each other. The default uses free public helpers from Google and Cloudflare. They only see network addresses, never your text, which travels straight between devices.'),
          seg([['default', 'Default'], ['lan', 'Same network'], ['custom', 'Custom']], p2p.mode || 'default', v => setIce(v)),
          (p2p.mode === 'custom') && field('Your own servers (one per line)', textarea({ rows: 4, value: p2p.ice === 'none' ? '' : p2p.ice, placeholder: 'stun:stun.example.com:3478\nturn:turn.example.com:3478 user password', autocapitalize: 'off', spellcheck: 'false', onChange: e => setIce('custom', e.target.value) })),
          note('Some mobile networks block direct links. If a friend cannot connect, try Wi-Fi or add a TURN server above.'))]; } },

    { id: 'dict', title: 'Dictionary', ico: 'dict', kw: 'words custom dictionary spelling ignore',
      sub: () => `${fmt(S.settings.dict.length)} words you added`,
      render: () => { const { s } = L(); return [
        h('div', { class: 'sect' }, `Your words (${fmt(s.dict.length)})`),
        h('div', { class: 'row wrap', style: { padding: '0 16px' } }, s.dict.length ? s.dict.slice(0, 60).map(w => h('button', { class: 'chip sl', 'aria-label': `Remove ${w}`, onClick: () => { s.dict.splice(s.dict.indexOf(w), 1); saveSettings(); draw(); } }, w, ic('close'))) : h('p', { class: 't-small muted' }, 'Words you add while writing appear here. Character and place names are added automatically.')),]; } },

    { id: 'data', title: 'Backup and data', ico: 'download', kw: 'backup restore export import data storage json save copy move device',
      sub: () => 'Back up or move your books',
      render: () => [pad(
        note('A backup holds every book, chapter, character and setting in one file. Your API key and update token are left out.'),
        btn('Back up everything', backupAll, '', 'download'),
        btn('Restore from a backup', restoreSheet, 'outlined', 'upload'),
        h('div', { class: 't-small muted', id: 'storage-est' }, ''))] },

    { id: 'about', title: 'Updates and about', ico: 'refresh', kw: 'update version changelog whats new release github token about licence',
      sub: () => `Version ${VERSION}`,
      render: () => [
        updateCard(set),
        h('button', { class: 'li sl', onClick: () => whatsNewSheet() }, h('span', { class: 'grow' }, 'What’s new', h('div', { class: 'sub' }, `See everything in ${VERSION}`)), ic('chev')),
        h('div', { style: { padding: '8px 16px 24px' }, class: 't-small muted' }, 'Your books stay on this device. HyPen is built with Rust.')] },
  ];

  /* ---------- backup ---------- */
  async function backupAll() {
    try {
      const books = await kvAll('book:');
      const settings = JSON.parse(JSON.stringify(S.settings));
      if (settings.ai) settings.ai.key = ''; if (settings.update) settings.update.token = '';
      const file = { app: 'HyPen', format: 1, version: VERSION, at: new Date().toISOString(), settings, books };
      const day = new Date().toISOString().slice(0, 10);
      const r = await saveFile(`HyPen backup ${day}.json`, 'application/json', new TextEncoder().encode(JSON.stringify(file)));
      toast(r?.where ? `Saved to ${r.where}.` : `Backed up ${books.length} ${books.length === 1 ? 'book' : 'books'}.`);
    } catch (e) { toast('Backup failed: ' + (e.message || e)); }
  }
  async function restoreSheet() {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); if (data.app !== 'HyPen' || !Array.isArray(data.books)) throw 0; }
    catch { return toast('That is not a HyPen backup file.'); }
    const n = data.books.length;
    const withSettings = h('input', { type: 'checkbox', checked: true });
    sheet({ title: 'Restore this backup?',
      body: h('div', { class: 'stack' }, h('p', {}, `${n} ${n === 1 ? 'book' : 'books'} from ${String(data.at || '').slice(0, 10) || 'an earlier backup'}.`),
        h('p', { class: 't-small muted' }, 'Books with the same name on this device are replaced by the backup’s copy. Other books stay.'),
        h('label', { class: 'row' }, withSettings, h('span', {}, 'Also restore settings (your API key stays as it is)'))),
      actions: (close) => [btn('Cancel', close, 'text'), btn('Restore', async () => {
        try {
          for (const b of data.books) if (b?.id) await kvSet('book:' + b.id, b);
          if (withSettings.checked && data.settings) { const keep = { key: S.settings.ai?.key, token: S.settings.update?.token }; Object.assign(S.settings, data.settings); if (S.settings.ai) S.settings.ai.key = keep.key || ''; if (S.settings.update) S.settings.update.token = keep.token || ''; await saveSettings(); }
          toast('Restored. Reloading…'); setTimeout(() => location.reload(), 600);
        } catch (e) { toast('Restore failed: ' + (e.message || e)); }
      })] });
  }

  /* ---------- screens ---------- */
  const open = (id) => { page = id; if (!unback) unback = pushBack(() => close()); draw(); root.querySelector('.scroll')?.scrollTo(0, 0); };
  function close() { page = null; if (unback) { const u = unback; unback = null; u(); } draw(); }
  const goBack = () => { if (page) close(); else back(); };
  let query = '';

  function list() {
    const q = query.trim().toLowerCase();
    const shown = SECTIONS.filter(x => !q || (x.title + ' ' + x.kw).toLowerCase().includes(q));
    return [
      h('div', { class: 'set-search' }, ic('search'), input({ type: 'search', placeholder: 'Search settings', value: query, 'aria-label': 'Search settings', autocapitalize: 'off',
        onInput: (e) => { query = e.target.value; const l = root.querySelector('.set-list'); l.replaceChildren(l.firstElementChild, ...list().slice(1)); } })),
      ...(shown.length ? shown.map((x, i) => h('button', { class: 'set-row sl', style: { '--i': i }, onClick: () => open(x.id) },
        h('span', { class: 'set-ico', html: icon(x.ico) }), h('span', { class: 'grow' }, h('b', {}, x.title), h('span', {}, x.sub())), h('span', { class: 'lead', html: icon('chev') })))
        : [h('p', { class: 'muted', style: { padding: '24px 16px' } }, 'Nothing matches that. Try “font”, “key” or “backup”.')])];
  }

  function draw() {
    const sec = SECTIONS.find(x => x.id === page);
    root.replaceChildren(
      h('div', { class: 'appbar' }, iconBtn('back', 'Back', goBack), h('div', { class: 'title' }, sec ? sec.title : 'Settings')),
      h('div', { class: 'scroll' }, h('div', { class: 'wide', style: { paddingBottom: '64px' } },
        sec ? h('div', { class: 'set-page' }, ...sec.render()) : h('div', { class: 'set-list' }, ...(() => { const l = list(); const first = l[0]; return [first, ...l.slice(1)]; })()))));
    if (page === 'data') navigator.storage?.estimate?.().then(e => { const el = root.querySelector('#storage-est'); if (el && e?.usage != null) el.textContent = `HyPen is using about ${(e.usage / 1048576).toFixed(1)} MB on this device.`; }).catch(() => {});
  }
  return { el: root, show: () => { page = null; query = ''; if (unback) { unback(); unback = null; } draw(); } };
}
