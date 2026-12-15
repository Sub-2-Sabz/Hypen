# HyPen

A novel-writing studio. Rust core (Tauri 2), Material 3 UI, one codebase for Windows, Linux, Android and iOS.

## What is in it

- **Editor**: Docs-style rich text (fonts, sizes, colours, highlight, alignment, line spacing, lists, checklists, tables, images, links, quotes, scene breaks, find & replace, print, version history), page view, word goal tracking.
- **Autocorrect**: ~300 typo and contraction fixes, sentence-start capitalisation that understands dialogue tags, accidental-caps repair, your own pairs in Settings. Runs in Rust on each word boundary; Ctrl+Z undoes a correction.
- **Auto-format**: smart quotes, em dashes, ellipses, spacing, applied live (Typography) and as a one-click whole-chapter pass.
- **AI assistant** (bring your own key: Anthropic, OpenAI, Gemini, OpenRouter, or any OpenAI-compatible URL): ghost-text continuation (Tab to accept), live warnings for plot holes, continuity, character and timeline slips plus grammar fixes with one-click apply, selection tools, chat, and per-chapter memory summaries. It reads your planner (synopsis, characters, world, beats) as context.
- **Planner**: synopsis, daily/total goals, 14-day chart, beat board with AI outline, characters, world notes, tasks.
- **Export**: .docx, .doc (RTF Word opens), .pdf, .rtf, .html, .md, .txt. Import .docx/.txt/.html (split into chapters at Heading 1).
- **Royal Road**: sign in inside the app, pick a fiction, post chapters as drafts or published.

## Build with GitHub

1. Create a repo, push this folder to `main`.
2. Actions → *Build HyPen* runs on push. Artifacts: Linux (.deb/.AppImage/.rpm), Windows (.msi/.exe), Android (debug APK), iOS.
3. iOS needs an Apple developer team: add the secret `APPLE_DEVELOPMENT_TEAM` (and signing setup). The job is allowed to fail until then.
4. Android release builds for the Play Store need a keystore; the workflow builds an installable debug APK.

Local: `npm install`, then `npm run tauri dev` (Rust + Node 20+ required). `npm run dev` runs the UI alone in a browser with localStorage.

## Known limits

- Royal Road has no public API. Posting replays the site's own forms; field names are constants at the top of `src-tauri/src/royalroad.rs`. If the site changes or shows a bot check, adjust them (or the Cloudflare check may block sign-in).
- PDF export uses built-in Latin fonts (typographic quotes become plain). For other scripts use Print → Save as PDF.
- API keys are stored in the app data folder as plain JSON, not the OS keychain.
- Not yet: real-time collaboration, comments/suggesting mode, EPUB export.
- `.word` is not a real file format; "Word" exports as .docx.
