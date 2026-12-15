mod ai;
mod autocorrect;
mod export;
mod format;
mod royalroad;
mod storage;

use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize, Default)]
struct AcOpts {
    #[serde(default)]
    caps: bool,
    #[serde(default)]
    extra: HashMap<String, String>,
}

#[tauri::command]
async fn autocorrect_word(word: String, before: String, opts: AcOpts) -> Option<String> {
    autocorrect::fix_word(&word, &before, opts.caps, &opts.extra)
}

/// One list of [from, to, text] edits per input block.
#[tauri::command]
async fn format_blocks(blocks: Vec<String>) -> Vec<Vec<(usize, usize, String)>> {
    blocks
        .iter()
        .map(|b| format::edits(b).into_iter().map(|e| (e.from, e.to, e.text)).collect())
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(royalroad::RrState::default())
        .invoke_handler(tauri::generate_handler![
            storage::store_list,
            storage::store_get,
            storage::store_put,
            storage::store_del,
            autocorrect_word,
            format_blocks,
            export::export_book,
            ai::ai_complete,
            royalroad::rr_login,
            royalroad::rr_logout,
            royalroad::rr_fictions,
            royalroad::rr_post_chapter,
        ])
        .run(tauri::generate_context!())
        .expect("error while running HyPen");
}
