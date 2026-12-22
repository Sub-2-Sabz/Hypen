# HyPen

A fast novel-writing app. Rust core, Material 3 monochrome UI, Tauri 2 shell for Android, iOS, Windows and Linux.

## Features
- Rich text editor, chapters, tables, images, find and replace
- Live autocorrect and auto format (offline, in Rust)
- AI assistant with your own API key (OpenAI-compatible, Anthropic, Gemini): live suggestions, rewrite, plot-hole and continuity warnings
- Planner: board, outline, story bible, goals
- Export: DOCX, DOC, PDF, EPUB, ODT, RTF, HTML, MD, TXT
- Royal Road: copies the formatted chapter and opens the author dashboard (Royal Road has no upload API)
- Live collaboration over a built-in relay

## Run in a browser (dev)
    cargo run --release -p hypen-tools -- web --port 8080 --ui ui

## Tests
    cargo test --release

## Build the apps
Push to GitHub (main or master). The **Build apps** workflow starts by itself; you can also run it from the Actions tab. Artifacts: Windows installers, Linux packages, macOS app, Android APK (signed with a throwaway key). iOS needs an Apple developer account and is not built automatically.
The `src-tauri` shell was written without network access and has not been compiled yet; expect to fix small build errors on the first CI run.

## Limits
PDF export is Latin-only. `.doc` is RTF content. No cloud sync or comments yet.

## Added in 0.4
- **Stats** (home screen, Stats card): words written per book, which books you asked the AI about, streaks, a 20-week heatmap, your best hours, per-book numbers, sprints and achievements.
- **Calmer suggestions**: only grey ghost text appears on its own. Accept it, take it one word at a time, ask for "Another", or dismiss it. Dismissing makes the assistant wait longer and stay quiet until you have written more. Idea chips only appear when you tap Ideas. Everything is under the tune button or Settings.
- **AI book details**: "Fill with AI" in Book details (and the book menu) reads your chapters and proposes a synopsis, genres, tags, warnings, tense and point of view. You review it first, or fill everything by hand.
- **Themes**: ten colour palettes, a custom colour mixer, true-black dark mode, corner shape, app font, animation level and tap feedback. Home screen, Themes card.
- **Motion**: screens slide in from the side you are heading to, springy sheets over a blurred backdrop, touch ripples, app bars that lift while scrolling, a floating button that shrinks, count-up numbers, animated nav pill, staggered AI replies and a drawn check on applied edits.
- **Writing sprints** (editor menu) and **typewriter scrolling**.

## Added in 0.3
- **Brainstormer** (main menu): an AI chat that sees every book, helps plan new ones and can create or edit them when you allow it (Settings > AI editing: Off / Ask me first / Allow directly). Every AI edit is saved to Version history first and can be undone.
- **Words**: definitions, synonyms, rhymes, "means like" search and Wikipedia (online), plus an offline writer's word bank and AI suggestions that fit your sentence.
- **Writing style per book**: tense, point of view and spelling are detected (or set in Details) and sent with every AI request.
- **You and your AI**: name, tone, reply length and standing instructions.
- **Export** is in the library menu, the editor's More menu and the Publish tab.
- Android: back button steps back through sheets and screens (press twice on the library to exit), the keyboard lifts sheets, and the system bars match the theme.
