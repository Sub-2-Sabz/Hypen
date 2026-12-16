//! The only file flutter_rust_bridge_codegen reads. Keep every fn here
//! thin — real logic lives in hypen-core/-sync/-ai/-export so it stays
//! reusable outside Flutter too (e.g. a future CLI or desktop-only build).

use hypen_core::{Chapter, Project, TextIssue};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

static ENGINE: OnceLock<hypen_autocorrect::AutocorrectEngine> = OnceLock::new();

/// Call once at startup with the bundled dictionary's asset paths.
pub fn init_autocorrect(aff_path: String, dic_path: String) -> Result<(), String> {
    let aff = std::fs::read_to_string(&aff_path).map_err(|e| e.to_string())?;
    let dic = std::fs::read_to_string(&dic_path).map_err(|e| e.to_string())?;
    let engine = hypen_autocorrect::AutocorrectEngine::load(&aff, &dic)?;
    ENGINE.set(engine).map_err(|_| "already initialized".to_string())
}

pub fn new_project(title: String) -> Project {
    Project { title, chapters: vec![], planner_notes: String::new() }
}

pub fn add_chapter(project: &mut Project, id: String, title: String) {
    project.chapters.push(Chapter::new(id, title));
}

pub fn chapter_text(project: &Project, chapter_index: usize) -> String {
    project.chapters[chapter_index].text()
}

pub fn insert_text(project: &Project, chapter_index: usize, at: u32, content: String) {
    project.chapters[chapter_index].insert(at, &content);
}

/// Whole-body replace — what the editor calls on each debounced change.
/// See the note on `Chapter::set_text` for why this isn't a fine-grained
/// diff yet.
pub fn set_chapter_text(project: &Project, chapter_index: usize, content: String) {
    project.chapters[chapter_index].set_text(&content);
}

pub fn planner_notes(project: &Project) -> String {
    project.planner_notes.clone()
}

pub fn set_planner_notes(project: &mut Project, notes: String) {
    project.planner_notes = notes;
}

pub fn save_project(project: &Project, path: String) -> Result<(), String> {
    project.save_to_file(&path).map_err(|e| e.to_string())
}

pub fn load_project(path: String) -> Result<Project, String> {
    Project::load_from_file(&path).map_err(|e| e.to_string())
}

pub fn export_docx(project: &Project, out_path: String) -> Result<(), String> {
    hypen_export::to_docx(project, &out_path).map_err(|e| e.to_string())
}

pub fn export_pdf(project: &Project, out_path: String) -> Result<(), String> {
    hypen_export::to_pdf(project, &out_path).map_err(|e| e.to_string())
}

pub fn royalroad_paste_text(project: &Project, chapter_index: usize) -> String {
    hypen_export::to_royalroad_paste(project, chapter_index)
}

// ---- Autocorrect / autoformat: offline, no key, always on ----

pub fn autoformat_text(text: String) -> String {
    hypen_autocorrect::autoformat(&text)
}

pub fn spellcheck_text(text: String) -> Vec<TextIssue> {
    match ENGINE.get() {
        Some(engine) => engine.check_spelling(&text),
        None => vec![],
    }
}

// ---- AI pass: optional, only runs if the user supplied their own key ----

/// `provider` is "gemini" or "openai"; `api_key` is whatever the user
/// pasted into Settings. HyPen never substitutes a key of its own —
/// call sites in Flutter should simply not call this if no key is set.
pub fn ai_suggest(
    recent_text: String,
    story_summary: String,
    provider: String,
    api_key: String,
) -> Vec<TextIssue> {
    runtime().block_on(async {
        let p = hypen_ai::provider_for(&provider, api_key);
        p.suggest(&recent_text, &story_summary).await
    })
}

// ---- P2P collaboration ----
// NOTE: wired against hypen-sync's libp2p-based SyncSession, which is
// itself written from memory and not yet compiled/run anywhere (see
// hypen-sync's module doc). Treat everything below as a first pass to
// debug against `cargo build`, not verified-working code.

static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();

fn runtime() -> &'static tokio::runtime::Runtime {
    RUNTIME.get_or_init(|| tokio::runtime::Runtime::new().expect("tokio runtime"))
}

type SyncRegistry =
    Mutex<HashMap<String, (Arc<Chapter>, tokio::sync::mpsc::Sender<hypen_sync::LocalEvent>)>>;
static SYNC_SESSIONS: OnceLock<SyncRegistry> = OnceLock::new();

fn sync_registry() -> &'static SyncRegistry {
    SYNC_SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Starts (or restarts) a p2p session for one chapter, keyed by project
/// id. `initial_state` is that chapter's current `state_update()` bytes
/// so the session starts from where the editor left off.
pub fn start_sync(project_id: String, chapter_id: String, chapter_title: String, initial_state: Vec<u8>) {
    let chapter = Arc::new(Chapter::from_state(chapter_id, chapter_title, &initial_state));
    let (tx, rx) = tokio::sync::mpsc::channel(32);
    sync_registry().lock().unwrap().insert(project_id.clone(), (chapter.clone(), tx));
    runtime().spawn(async move {
        let session = hypen_sync::SyncSession::new(project_id);
        let _ = session.run(chapter, rx).await;
    });
}

/// Call after every local edit so peers see it.
pub fn broadcast_local_edit(project_id: String, update_bytes: Vec<u8>) {
    if let Some((_, tx)) = sync_registry().lock().unwrap().get(&project_id) {
        let _ = tx.try_send(hypen_sync::LocalEvent::ChapterUpdated(update_bytes));
    }
}

/// Poll this (e.g. on a short timer while a sync session is active) to
/// pick up edits merged in from peers.
pub fn synced_chapter_text(project_id: String) -> Option<String> {
    sync_registry().lock().unwrap().get(&project_id).map(|(c, _)| c.text())
}
