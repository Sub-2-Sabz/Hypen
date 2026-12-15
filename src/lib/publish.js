// Export, import and Royal Road publishing dialogs.
import { invoke } from './ipc.js';
import { S, allChapterHtml, addChapter, saveProject } from './store.js';
import { h, dialog, field, toast, download } from './ui.js';

const FORMATS = [
  ['docx', 'Word (.docx)'], ['doc', 'Word 97-2003 (.doc)'], ['pdf', 'PDF (.pdf)'], ['rtf', 'Rich Text (.rtf)'],
  ['html', 'Web page (.html)'], ['md', 'Markdown (.md)'], ['txt', 'Plain text (.txt)'],
];

const select = (opts, value) => { const s = h('select', { class: 'in' }, opts.map(([v, l]) => h('option', { value: v }, l))); s.value = value; return s; };

export function exportDialog() {
  const fmt = select(FORMATS, 'docx');
  const scope = select([['all', 'Whole novel'], ['one', 'Current chapter only']], 'all');
  const note = h('p', { class: 'muted' }, 'PDF uses built-in Latin fonts. For other scripts, use Print → Save as PDF.');
  dialog('Export', h('div', { class: 'form' }, h('label', {}, 'Format', fmt), h('label', {}, 'Scope', scope), note), [
    { label: 'Cancel' },
    { label: 'Export', fn: async () => {
      try {
        let chapters = await allChapterHtml();
        if (scope.value === 'one') chapters = chapters.filter((c) => c.id === S.chapterId);
        const out = await invoke('export_book', { req: { title: S.project.title, author: S.project.author, format: fmt.value, chapters } });
        download(out.filename, out.mime, out.data);
        toast(`Saved ${out.filename}`);
      } catch (e) { toast(String(e).slice(0, 160)); return false; }
    } },
  ]);
}

// ---------- import (.docx, .txt, .md, .html) ----------
export async function importFile(file) {
  const name = file.name.replace(/\.[^.]+$/, '');
  const ext = file.name.split('.').pop().toLowerCase();
  let html;
  if (ext === 'docx') {
    const mammoth = (await import('mammoth/mammoth.browser.js')).default;
    html = (await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })).value;
  } else if (ext === 'html' || ext === 'htm') html = await file.text();
  else {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    html = (await file.text()).split(/\r?\n/).filter((l) => l.trim()).map((l) => `<p>${esc(l)}</p>`).join('');
  }
  // split into chapters at every top-level heading 1
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  const parts = [];
  let cur = { title: name, html: '' };
  for (const el of body.children) {
    if (el.tagName === 'H1') {
      if (cur.html) parts.push(cur);
      cur = { title: el.textContent.trim() || 'Chapter', html: '' };
    } else cur.html += el.outerHTML;
  }
  if (cur.html) parts.push(cur);
  for (const p of parts) await addChapter(p.title, p.html);
  toast(`Imported ${parts.length} chapter${parts.length === 1 ? '' : 's'}`);
  return parts.length;
}

// ---------- Royal Road ----------
export function royalRoadDialog() {
  const root = h('div', { class: 'form' });
  const log = h('div', { class: 'log' });
  const say = (t, bad) => log.append(h('div', { class: bad ? 'bad' : '' }, t));
  S.project.rr ||= {};

  const loginStep = () => {
    const email = field('Email', '', { type: 'email' });
    const pass = field('Password', '', { type: 'password' });
    const go = h('md-filled-button', { onClick: async () => {
      go.disabled = true;
      try { await invoke('rr_login', { email: email.value, password: pass.value }); pass.value = ''; await fictionStep(); }
      catch (e) { toast(String(e).slice(0, 200)); }
      go.disabled = false;
    } }, 'Sign in');
    root.replaceChildren(
      h('p', { class: 'muted' }, 'Your password is sent only to royalroad.com and is never saved.'),
      email, pass, go);
  };

  const fictionStep = async () => {
    let fictions = [];
    try { fictions = await invoke('rr_fictions'); } catch { /* manual id below */ }
    const pick = select([['', fictions.length ? 'Choose a fiction…' : 'Enter the id below'], ...fictions], S.project.rr.fictionId || '');
    const manual = field('or fiction id (the number in the fiction URL)', S.project.rr.fictionId || '');
    const checks = S.project.chapters.map((c) => ({ c, box: h('md-checkbox', { checked: c.id === S.chapterId }) }));
    const pre = h('textarea', { class: 'in', rows: 2, placeholder: 'Author note before chapter (optional)' });
    const post = h('textarea', { class: 'in', rows: 2, placeholder: 'Author note after chapter (optional)' });
    const pub = h('label', { class: 'inline' }, h('md-checkbox', { checked: false }), ' Publish immediately (otherwise leave as draft)');
    const go = h('md-filled-button', { onClick: async () => {
      const id = (pick.value || manual.value).trim();
      if (!id) return toast('Pick a fiction or enter its id');
      S.project.rr.fictionId = id; saveProject();
      const chosen = checks.filter((x) => x.box.checked);
      if (!chosen.length) return toast('Select at least one chapter');
      go.disabled = true;
      const htmls = Object.fromEntries((await allChapterHtml()).map((c) => [c.id, c.html]));
      for (const { c } of chosen) {
        try {
          await invoke('rr_post_chapter', { fictionId: id, title: c.title, content: htmls[c.id], pre: pre.value, post: post.value, publish: pub.querySelector('md-checkbox').checked });
          say(`✓ ${c.title}`);
        } catch (e) { say(`✗ ${c.title}: ${e}`, true); break; }
        await new Promise((r) => setTimeout(r, 2500)); // be polite to the site
      }
      go.disabled = false;
    } }, 'Post chapters');
    root.replaceChildren(pick, manual,
      h('div', { class: 'checks' }, checks.map(({ c, box }) => h('label', { class: 'inline' }, box, ` ${c.title}`))),
      pre, post, pub, go, log);
  };

  dialog('Publish to Royal Road', root, [{ label: 'Sign out & close', fn: () => invoke('rr_logout').catch(() => {}) }]);
  loginStep();
}
