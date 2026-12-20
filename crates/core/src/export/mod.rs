//! One entry point, many formats.
mod docx;
mod epub;
mod odt;
mod pdf;
mod rtf;
mod text;
mod widths;
pub mod zip;

use crate::doc::Book;

pub struct Exported {
    pub ext: &'static str,
    pub mime: &'static str,
    pub bytes: Vec<u8>,
    /// Characters the format could not represent (PDF only).
    pub lost: usize,
}

pub const FORMATS: [&str; 9] = ["docx", "doc", "pdf", "epub", "odt", "rtf", "html", "md", "txt"];

pub fn export(book: &Book, format: &str) -> Result<Exported, String> {
    let done = |ext, mime, bytes| Ok(Exported { ext, mime, bytes, lost: 0 });
    match format {
        "docx" => done("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", docx::build(book)),
        // Word, WPS and LibreOffice open RTF content saved as .doc natively.
        "doc" => done("doc", "application/msword", rtf::build(book)),
        "rtf" => done("rtf", "application/rtf", rtf::build(book)),
        "odt" => done("odt", "application/vnd.oasis.opendocument.text", odt::build(book)),
        "epub" => done("epub", "application/epub+zip", epub::build(book)),
        "html" => done("html", "text/html", text::html(book).into_bytes()),
        "md" => done("md", "text/markdown", text::markdown(book).into_bytes()),
        "txt" => done("txt", "text/plain", text::plain(book).into_bytes()),
        "pdf" => {
            let (bytes, lost) = pdf::build(book);
            Ok(Exported { ext: "pdf", mime: "application/pdf", bytes, lost })
        }
        other => Err(format!("unknown format: {other}")),
    }
}
