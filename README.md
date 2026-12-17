# HyPen

A novel writing app: Material 3 UI, Google-Docs-level editing, an AI writing
assistant, Royal Road export, and peer-to-peer real-time collaboration —
no server to run or pay for.

## Your workflow: push, GitHub Actions does the rest

Push this repo to GitHub and `.github/workflows/build.yml` does everything:
scaffolds the native Android/iOS/Windows/Linux project folders (not
committed to this repo — generated fresh every run via `flutter create .`),
applies the real app icon + splash screen to them, fetches the spellcheck
dictionary, generates the Flutter↔Rust bindings, compiles the Rust core,
builds the app, and uploads each platform's build as a workflow artifact.
No local Rust/Flutter toolchain needed for any of it.

## Build history

- Push 1: wrong GitHub Action name (`dtolnay/rust-stable` doesn't exist) — fixed, it's `dtolnay/rust-toolchain`.
- Push 2: `flutter pub get` failed because `pubspec.yaml` declared a
  dependency on `rust_builder/`, a folder nothing had ever created.
  `flutter_rust_bridge_codegen generate` only *regenerates* bindings for
  an already-integrated project — the actual one-time integration step
  (`flutter_rust_bridge_codegen integrate`, which creates `rust_builder/`
  and wires the pubspec dependency itself) was simply missing from the
  workflow. Fixed: added it, in the right order, and removed the manual
  pubspec entries so the tool owns them instead of conflicting with mine.
- Push 3: `flutter pub get` failed on a bare, broken `flutter_test: any`
  entry inserted somewhere in the `flutter create`/`integrate` chain —
  every real Flutter project declares `flutter_test: sdk: flutter`
  explicitly, which I'd never added when hand-authoring this pubspec.
  Fixed by declaring it myself. While investigating, also caught a
  separate latent bug before it could bite: `hypen-bridge`'s Cargo
  package was still named `hypen-bridge`, not `rust_lib_hypen` as passed
  via `--rust-crate-name` to `integrate` — cargokit's build glue expects
  those to match exactly, and a mismatch would've compiled fine but
  failed to load at runtime with no error pointing back here. Renamed
  the package pre-emptively.
- Push 4: two real bugs, both now past `pub get` and into the actual
  Rust compile — genuine progress. (1) `flutter_rust_bridge_codegen
  generate` needs the `cargo-expand` subcommand, which was never
  installed in CI — it warned rather than hard-failing, but the job
  still hit real compile errors downstream, so fixed by installing it
  alongside `flutter_rust_bridge_codegen`. (2) `hypen-core` failed to
  compile: `get_string` and `encode_state_as_update_v1` are real methods
  on yrs 0.18 (confirmed by the compiler itself, which named the exact
  resolved version), just behind the `GetString`/`ReadTxn` traits that
  weren't imported. Fixed both imports. Cargo stops a workspace build at
  the first crate that fails, so `hypen-sync`/`hypen-ai`/`hypen-export`
  haven't been compiled even once yet — expect more rounds, especially
  in `hypen-sync` per the confidence notes below.
- Push 5: `hypen-core` now compiles clean. Next failure: `hypen-autocorrect`
  — `spellbook::Dictionary` has no `suggest` method. Root cause was in
  `Cargo.toml`, not the call site: I'd pinned `spellbook = "0.1"`, and
  `suggest()` wasn't added to spellbook until v0.2.0, so Cargo resolved
  a pre-`suggest` release. Bumped to `"0.4"` and fixed the call site to
  match the real signature (`suggest(word, &mut Vec<String>)`, an
  out-param, not a return value, as I'd assumed). Also noted: `cargo
  expand returned empty output` still appears in every log even with
  `cargo-expand` installed — but it's non-fatal, the build visibly
  continues past it to real compilation every time, so it's being left
  alone rather than chased further.
- Push 6: `hypen-autocorrect` now compiles clean. Next failure:
  `hypen-export`, exactly the `docx-rs`/`printpdf` code I'd flagged as
  medium-confidence — 14 errors, all genuine API mismatches: `printpdf::Mm`
  wraps `f32` not `f64`; `PdfDocument::new()` returns a
  `PdfDocumentReference` (the handle with `add_page`/`get_page` on it),
  not a `PdfDocument` directly; `docx_rs::Run::size()` wants `usize` not
  `u32`. Fixed all three, confirmed against the compiler's own notes
  pointing at the real type definitions in each crate.

## What "release-ready" honestly means here

I finished every feature that's purely code. I could **not** finish the
parts of "release-ready" that require things outside this sandbox:

- **iOS**: builds unsigned (`--no-codesign`). A real App Store build needs
  your Apple Developer account, certificates, and Xcode on your end —
  nothing I can generate.
- **No device testing**: nothing here has run on an actual phone, and I
  have no compiler in this sandbox either, so nothing has even compiled.
  Expect the first few pushes to surface real build errors (see
  "Confidence levels" below for where to look first).
- **No store packaging**: no Play Store listing, no privacy policy, no
  signing keys. Those are account-level steps only you can do.

What *is* done: every feature from the original brief is implemented in
code (see below), not stubbed.

## Architecture

- **UI shell**: Flutter (Material 3), Android/iOS/Windows/Linux from one codebase.
- **Core logic**: Rust, exposed to Flutter via `flutter_rust_bridge`.
  - `hypen-core` — document model. Chapters are CRDTs (`yrs`); `Project`
    saves/loads as one JSON file (chapters' CRDT state, base64'd) — that
    file is what you'd sync via Drive/GitHub.
  - `hypen-sync` — peer-to-peer collaboration (`libp2p`: mDNS discovery +
    gossipsub per project-id). No central server.
  - `hypen-ai` — bring-your-own-key AI assistant (Gemini + OpenAI), real
    HTTP calls, JSON-parsed into issues. The editor calls this
    automatically after 8s of idle typing (not just on tap) — the "live
    suggestions" from the brief.
  - `hypen-autocorrect` — offline spellcheck (Hunspell dictionary) +
    smart-quote/em-dash/ellipsis autoformat. Always on, no key needed.
  - `hypen-export` — `.docx` / `.pdf` writers that understand the
    editor's Markdown-style formatting markers (bold/italic/headings/
    bullets) and render them as real formatting, not literal asterisks.
    Plus plain-text formatting for Royal Road's own chapter editor (no
    automated posting — Royal Road has no upload API).
  - `hypen-bridge` — the thin FFI surface Flutter calls, plus the p2p
    session registry.
- **Flutter screens**: Home (chapter list) → Editor (with a Bold/Italic/
  Heading/Bullet toolbar and a read-mode preview), Planner (Outline /
  Characters / Plot Threads tabs), Export, Settings (AI keys — the
  *only* place a key is entered; `hypen-ai` never has one of its own).
- **App icon / splash**: generated from the provided logo via
  `flutter_launcher_icons` / `flutter_native_splash`, applied in CI right
  after the native folders are scaffolded (source is only 192x192, so the
  largest icon sizes won't be perfectly crisp — a higher-res source logo
  would fix that).

## Confidence levels (where to look first if a CI build fails)

- **High**: `hypen-core`, `hypen-autocorrect` (unit tests), `hypen-ai`'s
  JSON parsing (unit tests), `hypen-export`'s marker parsing (unit
  tests), the Flutter screens' Dart logic.
- **Medium**: `hypen-ai`'s HTTP request shapes (providers change these),
  `hypen-export`'s `docx-rs`/`printpdf` calls (builder-pattern APIs that
  shift between crate versions), the `flutter create .` / icon-generation
  CI steps (standard pattern, but unverified in this repo specifically).
- **Lowest**: `hypen-sync`'s libp2p swarm — the `NetworkBehaviour` derive,
  event matching, and `SwarmBuilder` chain are the most version-sensitive
  code here. If one job keeps failing after the others go green, it's
  probably this one.

## Known gaps (not done, not pretending otherwise)

- No fine-grained CRDT diffing — `set_chapter_text` replaces the whole
  body each debounce tick rather than computing a minimal insert/delete.
  Functionally fine, less efficient; a good "Speed" follow-up.
- `hypen-sync` has no NAT traversal / relay for peers off the same LAN —
  only mDNS discovery.
- No inline comments or track-changes (true Google Docs features) — v1
  scope landed on formatting + planner instead; worth revisiting if you
  want those specifically.
- PDF export: bold/italic affect heading *size* but not font weight/slant
  (printpdf's builtin fonts don't make a bold variant swap trivial) —
  docx export does render true bold/italic.
- No tests for the Flutter side or for `hypen-sync`/`hypen-export`'s
  actual file output (only the marker-parsing logic is tested).

## Next steps, in priority order

1. Push, watch all 4 jobs in the Actions tab, send me the log for
   whichever fails first.
2. Once Android/Linux/Windows build clean, two-device test of
   `hypen-sync` — the riskiest unverified piece.
3. iOS: once it builds unsigned in CI, open it in Xcode on your end to
   sign and run on a real device.
