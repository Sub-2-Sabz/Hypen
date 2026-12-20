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
