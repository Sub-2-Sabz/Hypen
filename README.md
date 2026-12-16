# HyPen

A novel writing app: Material 3 UI, Google-Docs-level editing, an AI writing
assistant, Royal Road export, and peer-to-peer real-time collaboration —
no server to run or pay for.

## Your workflow: push, GitHub Actions does the rest

Push this repo to GitHub and `.github/workflows/build.yml` builds all 4
platforms on its own — fetches the spellcheck dictionary, generates the
Flutter↔Rust bindings, compiles the Rust core, and builds the app, then
uploads each platform's build as a workflow artifact. You don't need a
local Rust/Flutter toolchain for any of that.

The one thing *I* can't do for you from here: I have no compiler or
network in this sandbox, so none of this code has actually built yet.
That means the first push or two may hit genuine compile errors —
mismatched crate APIs, mainly (see "Confidence levels" below for where
those are most likely). That's not an extra step for *you* — it's CI
doing exactly its job. When a build fails, open the failing job's log
and paste me the error; I'll fix the code, you push again.

## Architecture

- **UI shell**: Flutter (Material 3), Android/iOS/Windows/Linux from one codebase.
- **Core logic**: Rust, exposed to Flutter via `flutter_rust_bridge`.
  - `hypen-core` — document model. Chapters are CRDTs (`yrs`); `Project`
    saves/loads as one JSON file (chapters' CRDT state, base64'd) — that
    file is what you'd sync via Drive/GitHub.
  - `hypen-sync` — peer-to-peer collaboration (`libp2p`: mDNS discovery +
    gossipsub per project-id). No central server.
  - `hypen-ai` — bring-your-own-key AI assistant (Gemini + OpenAI), real
    HTTP calls, JSON-parsed into issues the editor can render.
  - `hypen-autocorrect` — offline spellcheck (Hunspell dictionary) +
    smart-quote/em-dash/ellipsis autoformat. Always on, no key needed.
  - `hypen-export` — `.docx` / `.pdf` writers, plus plain-text formatting
    for pasting into Royal Road's own chapter editor (no automated
    posting — Royal Road has no upload API).
  - `hypen-bridge` — the thin FFI surface Flutter calls, plus the p2p
    session registry.
- **Flutter screens**: Home (chapter list) → Editor, Planner, Export,
  Settings (AI keys). Settings is the *only* place a key is entered;
  `hypen-ai` never has a key of its own.
- **CI/CD**: see above — this is the whole build story, by design.

## Confidence levels (where to look first if a CI build fails)

- **High**: `hypen-core`, `hypen-autocorrect` (has unit tests), the
  Flutter screens' Dart logic, `hypen-ai`'s JSON parsing (has unit
  tests) — stable, simple APIs.
- **Medium**: `hypen-ai`'s actual HTTP request shapes (Gemini/OpenAI do
  change these), `hypen-export`'s `docx-rs`/`printpdf` calls
  (builder-pattern APIs that shift between crate versions).
- **Lowest**: `hypen-sync`'s libp2p swarm — the `NetworkBehaviour` derive,
  event matching, and `SwarmBuilder` chain are the most version-sensitive
  code here. If one job keeps failing, it's probably this one.

## Known gaps (not done, not pretending otherwise)

- No fine-grained CRDT diffing — `set_chapter_text` replaces the whole
  body each debounce tick rather than computing a minimal insert/delete.
  Functionally fine, less efficient; a good "Speed" follow-up.
- `hypen-sync` has no NAT traversal / relay for peers off the same LAN —
  only mDNS discovery.
- No app icon wiring, no splash screen, no store packaging/signing.
- Material 3 visuals are default seed-color theming, not a custom design
  pass against the logo beyond the seed color.
- No tests for the Flutter side or for `hypen-sync`/`hypen-export`.

## Next steps, in priority order (Feature > Looks > Speed)

1. Push, watch the 4 jobs in the Actions tab, fix whatever fails (bring
   me the log).
2. Two-device test of `hypen-sync` once it builds — riskiest unverified piece.
3. Visual polish pass — custom Material 3 tokens pulled from the logo,
   not just its seed color.
