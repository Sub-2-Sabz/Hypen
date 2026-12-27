// Settings: appearance, autocorrect, AI, dictionary.
import { suggestPanel } from './suggest.js';
import { themeSheet, themeName } from './theme.js';
import { ask } from './ai.js';
import { h, ic, icon, iconBtn, btn, sheet, toast, field, input, textarea, select, seg, switchRow, fmt } from './lib.js';
import { TONES, LENGTHS, INITIATIVE, EDIT_MODES } from './aictx.js';
import { S, saveSettings } from './state.js';
import { PRESETS, presetOf, applyPreset, listModels } from './providers.js';
import { typographySheet } from './typography.js';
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

export function settingsView(back) {
  const root = h('div', { class: 'view' });
  const set = (path, v) => { const k = path.split('.'); let o = S.settings; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; saveSettings(); };
  function draw() {
    const s = S.settings, a = s.autocorrect, ai = s.ai;
    const preset = presetOf(ai);
    const models = [...new Set([ai.model, ...(ai.fetched?.[preset] || []), ...PRESETS[preset].models].filter(Boolean))];
    const sw = (label, sub, path, val) => switchRow(label, sub, val, v => set(path, v));
    root.replaceChildren(
      h('div', { class: 'appbar' }, iconBtn('back', 'Back', back), h('div', { class: 'title' }, 'Settings')),
      h('div', { class: 'scroll' }, h('div', { class: 'wide', style: { paddingBottom: '64px' } },
        h('div', { class: 'sect' }, 'Appearance'),
        h('div', { style: { padding: '0 16px' } }, seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme, v => set('theme', v))),
        h('button', { class: 'li sl', onClick: () => themeSheet(draw) }, h('span', { class: 'theme-dot' }), h('span', { class: 'grow' }, 'Themes and style', h('div', { class: 'sub' }, `${themeName()} · corners, fonts, animations`)), ic('chev')),
        switchRow('White paper in dark mode', 'Like the logo: a bright page on black', s.paper === 'white', v => set('paper', v ? 'white' : 'match')),
        h('button', { class: 'li sl', onClick: typographySheet }, h('span', { class: 'grow' }, 'Page and text', h('div', { class: 'sub', style: { fontFamily: stack(s.font) } }, `${s.font || 'Book serif'} · ${s.fontSize}px · font, spacing, page colour`)), ic('chev')),
        h('div', { class: 'sect' }, 'Autocorrect and format'),
        sw('Smart quotes', '“curly” quotes and apostrophes as you type', 'autocorrect.smart_quotes', a.smart_quotes),
        sw('Dashes and ellipses', '-- becomes —, ... becomes …', 'autocorrect.dashes', a.dashes),
        sw('Capitalize sentences', 'Also fixes a lowercase “i”', 'autocorrect.capitalize', a.capitalize),
        sw('Fix common typos', 'teh → the, dont → don’t, stoped → stopped, and 480 more', 'autocorrect.typos', a.typos),
        sw('Tidy spacing', 'Double spaces and spaces before punctuation', 'autocorrect.spacing', a.spacing),
        sw('Smart grammar fixes', 'a apple → an apple, “the the” → “the”, THe → The, monday → Monday', 'autocorrect.grammar', a.grammar),
        sw('Aggressive spelling fixes', 'Also correct near-misses when there is one clear answer. May touch invented words.', 'autocorrect.aggressive', a.aggressive),
        sw('Underline misspellings', null, 'spell', s.spell),
        sw('Style hints', 'Repeated words, filler, long sentences, dialogue tags', 'style', s.style),
        h('div', { class: 'sect' }, 'AI assistant'),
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
        memoryCard(),
        h('div', { class: 'sect' }, 'You and your AI'),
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
        h('div', { style: { padding: '0 16px' } }, field('Pen name', input({ value: s.author, placeholder: 'Used for new books', onChange: e => set('author', e.target.value.trim()) }))),
        h('div', { class: 'sect' }, `Dictionary (${fmt(s.dict.length)} words)`),
        h('div', { class: 'row wrap', style: { padding: '0 16px' } }, s.dict.length ? s.dict.slice(0, 60).map(w => h('button', { class: 'chip sl', 'aria-label': `Remove ${w}`, onClick: () => { s.dict.splice(s.dict.indexOf(w), 1); saveSettings(); draw(); } }, w, ic('close'))) : h('p', { class: 't-small muted' }, 'Words you add while writing appear here. Character and place names are added automatically.')),
        h('div', { class: 'sect' }, 'About and updates'),
        updateCard(set),
        h('div', { style: { padding: '0 16px 24px' }, class: 't-small muted' }, 'Your books stay on this device.'))));
  }
  return { el: root, show: draw };
}
