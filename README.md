<p align="center">
  <img src="branding/icon-1024.png" alt="HyPen" width="112">
</p>

<h1 align="center">HyPen</h1>

<p align="center">
  A fast, private novel-writing app with an AI co-author you control.<br>
  Windows · Linux · Android · iOS (build it yourself)
</p>

<p align="center">
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="#download">Download</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#how-it-works">How it works</a>
</p>

---

HyPen is built for people who write long fiction: web-serial authors, novelists, anyone with a hundred chapters and a memory that cannot hold them all. The writing engine is a dependency-free Rust core. The interface is one small web front end in a Tauri 2 shell, so the same app runs on desktop and phone.

Your books live on your device. The AI is bring-your-own-key: text goes only to the provider you choose.

## Highlights

| | |
|---|---|
| **Write** | Rich text with a compact toolbar, chapters and a scene outline you can reorder, snippets (`;sb`), writing insights (readability, rhythm, repeated words), tables, images, find and replace, version history, focus mode, typewriter scrolling, sprints and daily goals. |
| **Autocorrect** | Offline and instant, in Rust: smart quotes, dashes, about 950 typo fixes, a/an, doubled words, stuck caps, and real-word mix-ups such as *should of*, *its a* and *they was*, dialogue-tag commas, and it learns the words you undo. Dialect and your own dictionary are left alone. |
| **AI assistant** | Ghost-text continuations, twelve one-tap actions on a selection or paragraph (tighter, more vivid, show don’t tell, polish dialogue…), margin warnings for plot holes and continuity slips (only when it can quote your text), and a chat that has read your whole book. |
| **Brainstormer** | A chat that sees every book you have. It plans new ones and, if you allow it, edits chapters and details. Every AI edit is saved to history first. |
| **Characters** | A cast per book, detected from your chapters. Find lookalike characters, fetch reference photos from AniList, MyAnimeList and Wikipedia, and build a full character sheet. |
| **Plan** | Board, outline, story bible, goals and statistics. |
| **Co-write** | Write one chapter with friends, live. No server and no account. See [below](#co-writing-without-a-server). |
| **Publish** | Export to DOCX, DOC, PDF, EPUB, ODT, RTF, HTML, Markdown and text. A Royal Road helper copies the formatted chapter and opens your dashboard. |
| **Recap** | From 15 December to 31 January, a swipeable story of your writing year that you can save as a picture. |
| **Make it yours** | Ten colour palettes or any exact colour, heading fonts, cut corners on or off, spacing, navigation style, gentle or lively animation, high contrast. |

## Download

Every push to `main` builds the apps and publishes a release. Open **Releases** and pick the file for your system:

| System | File |
|---|---|
| Android | `HyPen-<version>-android-arm64.apk` (allow *Install unknown apps* once) |
| Windows | `HyPen-<version>-windows-x64-setup.exe` or `.msi` |
| Linux | `.AppImage`, `.deb` or `.rpm` |

After the first install HyPen updates itself: **Settings → Updates and about → Check for updates**. If GitHub limits requests, the check falls back to the public release feed. A private repository needs an access token in the same screen.

iOS needs an Apple developer account to sign a build, so it is not part of the automatic release.

## Co-writing without a server

Co-writing connects devices directly using WebRTC. One person hosts a chapter and each friend swaps one short code with them:

1. The host opens a chapter, then **⋯ → Co-write → Invite friends**, and sends the invite code.
2. The friend chooses **Join with a code**, pastes it, and sends back the reply code.
3. The host pastes the reply. Both edit the same chapter live and see each other’s cursors.

Text travels straight between devices. Public STUN helpers (Google and Cloudflare by default) only help two devices find each other. You can switch to *Same network only* or list your own STUN/TURN servers under **Settings → Co-writing**. Some mobile networks block direct links; Wi-Fi almost always works. For larger groups, point everyone at a relay (`hypen-tools relay`).

## How it works

```
ui/                 Vanilla JS + CSS front end (Material 3, monochrome, cut-corner motif)
crates/core         hypen-core: autocorrect, formatting, spelling, export, sync, AI plumbing (std only)
crates/tools        hypen-tools: dev web server, relay, command-line helpers
src-tauri/          Tauri 2 shell for desktop and Android
.github/workflows   Build and release pipeline
```

The UI talks to Rust through one call, `core(name, args)`. In the app that is a Tauri command; in development it is `POST /call/<name>` on a small local server, so the whole UI can be tested in an ordinary browser.

## Build from source

You need Rust (stable). For the apps you also need the Tauri CLI (`cargo install tauri-cli --version "^2"`) and the platform toolchain described in the Tauri docs.

```sh
# Run in a browser for development
cargo run --release -p hypen-tools -- web --port 8080 --ui ui

# Run the tests
cargo test --release

# Build a desktop app
cd src-tauri && cargo tauri build
```

### Releases and versions

`version.txt` holds the major and minor version (for example `1.3`). The workflow appends the run number, so builds are `1.3.<run>`. Release notes come from the matching section of [CHANGELOG.md](CHANGELOG.md). Add the next section there before you bump `version.txt`.

### Android signing

Builds are signed with a fixed key in `src-tauri/android/hypen-release.jks`, so updates install over each other. To use your own key, add the repository secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD`.

## Privacy

- Books, settings and API keys are stored on the device. Backups leave the API key and update token out.
- The AI receives the text it needs for a request, and only goes to the provider and address you configure.
- Online lookups (dictionary, character photos, updates) go to the services named in the screen that triggers them. No analytics.

## Limits

- PDF export covers Latin text only; `.doc` is Word-readable RTF.
- No comments or suggestion mode yet, and no cloud sync. Co-writing needs both people online.
- Royal Road has no upload API, so publishing is copy-and-open.
- Only the web build is exercised by automated browser tests. The Tauri shell, Android build and updater are verified through the release pipeline and on devices.

## Contributing

Issues and pull requests are welcome. Run `cargo test --release` before sending a change, keep the UI free of build steps, and add an entry to [CHANGELOG.md](CHANGELOG.md).

## Notices

HyPen embeds a word list derived from the Hunspell en_US dictionary; its licence is in `crates/core/data/words.LICENSE`. See [NOTICE](NOTICE).
