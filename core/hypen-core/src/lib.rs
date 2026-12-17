//! hypen-core: the shared document model.
//!
//! A chapter is a CRDT text (yrs/Yjs) so the same struct can be edited
//! locally, autocorrected, diffed for exports, and merged over p2p sync
//! without a separate "collab mode". One document format everywhere.

// GetString and ReadTxn are traits whose methods (get_string,
// encode_state_as_update_v1) only resolve when the trait itself is in
// scope -- yrs 0.18's compiler errors point at exactly this fix.
use yrs::{Doc, GetString, ReadTxn, Text, Transact};

mod issues;
pub use issues::{IssueKind, TextIssue};

pub struct Chapter {
    pub id: String,
    pub title: String,
    doc: Doc,
}

impl Chapter {
    pub fn new(id: impl Into<String>, title: impl Into<String>) -> Self {
        Self { id: id.into(), title: title.into(), doc: Doc::new() }
    }

    pub fn text(&self) -> String {
        let txn = self.doc.transact();
        self.doc.get_or_insert_text("content").get_string(&txn)
    }

    pub fn insert(&self, index: u32, content: &str) {
        let mut txn = self.doc.transact_mut();
        self.doc.get_or_insert_text("content").insert(&mut txn, index, content);
    }

    /// Replaces the whole chapter body. Simpler and far easier to get
    /// right than diffing the old/new text into minimal insert/delete
    /// ops, at the cost of coarser CRDT history — acceptable since
    /// Speed/Optimization is priority 3, not 1. A real per-keystroke
    /// diff can replace this later without changing the public API.
    pub fn set_text(&self, new_text: &str) {
        let mut txn = self.doc.transact_mut();
        let text = self.doc.get_or_insert_text("content");
        let len = text.len(&txn);
        if len > 0 {
            text.remove_range(&mut txn, 0, len);
        }
        text.insert(&mut txn, 0, new_text);
    }

    pub fn from_state(id: impl Into<String>, title: impl Into<String>, state: &[u8]) -> Self {
        let chapter = Self::new(id, title);
        chapter.apply_update(state);
        chapter
    }

    /// Bytes to hand to hypen-sync for a p2p merge, or to persist locally.
    pub fn state_update(&self) -> Vec<u8> {
        self.doc.transact().encode_state_as_update_v1(&Default::default())
    }

    pub fn apply_update(&self, update: &[u8]) {
        let mut txn = self.doc.transact_mut();
        yrs::updates::decoder::Decode::decode_v1(update)
            .map(|u| txn.apply_update(u))
            .ok();
    }
}

pub struct Project {
    pub title: String,
    pub chapters: Vec<Chapter>,
    /// Planner notes: outline, character sheets, plot threads.
    pub planner_notes: String,
}

/// On-disk shape: title + planner notes + each chapter's CRDT state,
/// base64'd so the whole thing is one readable JSON file — the "local
/// files, optional sync to your own cloud" storage model from the brief.
/// Syncing it (Drive/GitHub) is just syncing this file; no extra format.
#[derive(serde::Serialize, serde::Deserialize)]
struct ChapterRecord {
    id: String,
    title: String,
    state_b64: String,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct ProjectRecord {
    title: String,
    planner_notes: String,
    chapters: Vec<ChapterRecord>,
}

impl Project {
    pub fn save_to_file(&self, path: &str) -> std::io::Result<()> {
        use base64::Engine;
        let record = ProjectRecord {
            title: self.title.clone(),
            planner_notes: self.planner_notes.clone(),
            chapters: self
                .chapters
                .iter()
                .map(|c| ChapterRecord {
                    id: c.id.clone(),
                    title: c.title.clone(),
                    state_b64: base64::engine::general_purpose::STANDARD
                        .encode(c.state_update()),
                })
                .collect(),
        };
        let json = serde_json::to_string_pretty(&record)?;
        std::fs::write(path, json)
    }

    pub fn load_from_file(path: &str) -> std::io::Result<Self> {
        use base64::Engine;
        let json = std::fs::read_to_string(path)?;
        let record: ProjectRecord = serde_json::from_str(&json)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        let chapters = record
            .chapters
            .into_iter()
            .map(|c| {
                let bytes = base64::engine::general_purpose::STANDARD
                    .decode(&c.state_b64)
                    .unwrap_or_default();
                Chapter::from_state(c.id, c.title, &bytes)
            })
            .collect();
        Ok(Self { title: record.title, planner_notes: record.planner_notes, chapters })
    }
}
