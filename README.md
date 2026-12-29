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

## Added in 1.2
- **Recap (HyPen Wrapped).** From 15 December to 31 January a banner on the home screen opens a swipeable story of your writing year: words, best day and streak, a day-by-day grid, your writing hours, most-written book, AI use, lead character and a read of your writing voice. It opens once on its own from the home screen, stays in Stats all year, and can be saved as a picture.
- **New look.** An editorial layout: big serif headlines, a cover-story home, a bento tools grid, a floating dock with a sliding highlight, chapters as a table of contents with a snippet of each, text-on-page chat, and the logo's cut corner as the recurring shape.
- **Motion.** Words rise into place, screens wipe in, sheets spring up and their rows stagger, the page turns when you change chapter, covers drift as you scroll, the AI "writes" lines while it thinks, and reaching your daily goal sets off a burst of shards.
- **Keyboard on Android.** The keyboard is now part of the window insets, so chats and sheets resize above it and the message box stays visible.
- **Better autocorrect.** About 120 more misspellings and a new two-word layer for mix-ups spell-checkers miss: should of, its a, your going, more then, their is, to much, lets go (only where it means let's). Dialect like gonna stays untouched.
- **Better AI.** It now sees each chapter's established facts (names, injuries, who knows what), matches your measured voice and a sample of your prose, cleans up its own output (no markdown, no echoed words), and plot-hole warnings are shown only if they quote real text from your book.

## Added in 1.0
- **Whole-book AI memory.** The AI keeps a short summary of every chapter and pulls relevant passages from earlier ones, so it knows your whole story, not only the open chapter. Settings → Book memory.
- **Characters are easier to find.** Home → Characters, the book menu, the editor's ⋮ menu and the Cast tab.
- **Automatic releases.** Every push to `main`/`master` builds Windows, Linux and Android and publishes a GitHub release named `v<version.txt>.<run number>` (for example v1.0.7). Change the first part in `version.txt`.
- **In-app updates.** HyPen checks the latest release of this repository when it opens (at most every 6 hours) and can download and install it: Android opens the system installer (allow "Install unknown apps" once), Windows runs the installer, Linux swaps the AppImage or opens the .deb/.rpm. Settings → About and updates. For a private repository add a GitHub token there.
- **One-time Android reinstall.** Builds are now signed with a fixed key (`src-tauri/android/hypen-release.jks`), so future updates install over each other. Builds made before 1.0 used a different key: export your books, uninstall the old app once, then install 1.0. To use your own key instead, add repository secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD`.

## Added in 0.5
- **Characters:** a Cast tab in every book. Find characters the app spots in your chapters (offline) or ask the AI to scan, create your own, and open a character page with Looks, Mind, Story, Board and Chat. "Find lookalikes" suggests characters a description reminds you of, searches AniList, Jikan (MyAnimeList) and Wikipedia for photos, and "Visualize" builds a full sheet with lines you can paste straight into a chapter. Photos you attach are read by vision models; the AI names only fictional characters, never real people.
- **Autocorrect:** about 480 built-in typo fixes (in `crates/core/data/typos.txt`), plus a/an agreement, doubled words ("the the"), stuck caps ("THe"), and capitalised days and months. Your own dictionary always wins. Turn the grammar rules off in Settings.
- **Italic thoughts:** the AI now sees italics as *asterisks*. In a third-person book, first-person italics are treated as a character's direct thoughts: never flagged as point-of-view or tense errors, excluded from tense/POV detection, and written back as real italics.
- Remote photos need the `img-src https:` rule that is now in `src-tauri/tauri.conf.json`.
