//! Project helpers: build a Book from stored project JSON, publishing HTML, history diffs.
use crate::doc::*;
use crate::html;
use crate::json::Json;
use crate::util::esc;

/// `data:image/jpeg;base64,...` → (bytes, w, h). Anything that is not a JPEG is ignored.
fn cover_from_data_url(u: &str) -> Option<(Vec<u8>, u32, u32)> {
    let b64 = u.split_once("base64,")?.1;
    let bytes = crate::util::b64_decode(b64);
    let (w, h, _) = jpeg_size(&bytes)?;
    Some((bytes, w, h))
}

pub fn book_from_json(b: &Json) -> Book {
    Book {
        cover: cover_from_data_url(b.get("cover").as_str()),
        synopsis: b.get("synopsis").as_str().to_string(),
        genres: b.get("genres").as_arr().iter().map(|g| g.as_str().to_string()).filter(|g| !g.is_empty()).collect(),
        font: b.get("font").as_str().chars().filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-').collect(),
        title: b.get("title").as_str().to_string(),
        author: b.get("author").as_str().to_string(),
        chapters: b
            .get("chapters")
            .as_arr()
            .iter()
            .map(|c| Chapter { title: c.get("title").as_str().to_string(), blocks: html::parse(c.get("html").as_str()) })
            .collect(),
    }
}

/// Chapter HTML tuned for pasting into Royal Road's editor.
pub fn royal_road_html(title: &str, body_html: &str, note_before: &str, note_after: &str) -> (String, String) {
    let blocks = html::parse(body_html);
    let body = html::to_html(&blocks);
    let note = |n: &str| {
        if n.trim().is_empty() {
            String::new()
        } else {
            format!("<blockquote><p><i>Author's note:</i> {}</p></blockquote><hr>", esc(n.trim()))
        }
    };
    let rule = |n: &str| if n.trim().is_empty() { String::new() } else { "<hr>".to_string() };
    let full = format!("{}{body}{}{}", note(note_before), rule(note_after), note(note_after).replace("<hr>", ""));
    let plain = format!("{}\n\n{}\n\n{}", note_before.trim(), plain_text(&blocks), note_after.trim()).trim().to_string();
    let _ = title;
    (full, plain)
}

/// (words added, words removed) between two plain texts.
pub fn word_diff(old: &str, new: &str) -> (usize, usize) {
    let (a, b): (Vec<&str>, Vec<&str>) = (old.split_whitespace().collect(), new.split_whitespace().collect());
    let mut pre = 0;
    while pre < a.len() && pre < b.len() && a[pre] == b[pre] {
        pre += 1;
    }
    let mut suf = 0;
    while suf < a.len() - pre && suf < b.len() - pre && a[a.len() - 1 - suf] == b[b.len() - 1 - suf] {
        suf += 1;
    }
    (b.len() - pre - suf, a.len() - pre - suf)
}
