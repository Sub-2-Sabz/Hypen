//! hypen-export: write a Project out to .docx / .pdf.
//! Royal Road has no upload API, so there's a third path: format the
//! chapter as the plain text Royal Road's editor expects, and the
//! Flutter side opens the upload page for the user to paste it in.
//! ".doc"/".word" in the brief both mean this same .docx writer --
//! the legacy binary .doc format has no good pure-Rust writer, and
//! every modern "Word" install opens .docx natively.
//!
//! The editor's formatting toolbar writes Markdown-style markers
//! (**bold**, *italic*, "# " headings, "- " bullets) directly into the
//! plain-text chapter body -- see app/lib/services/markdown_format.dart.
//! `parse_inline` below is the Rust-side mirror of that same marker set,
//! so what you see in the editor's preview is what comes out in the
//! exported file.

use docx_rs::{Docx, Paragraph, Run, RunFonts};
use hypen_core::Project;
use printpdf::{BuiltinFont, Mm, PdfDocument, PdfDocumentReference};
use std::io::Write;

/// One run of text with the formatting the markers imply.
struct Span {
    text: String,
    bold: bool,
    italic: bool,
}

enum Line {
    Heading(Vec<Span>),
    Bullet(Vec<Span>),
    Paragraph(Vec<Span>),
}

fn parse_inline(text: &str) -> Vec<Span> {
    let mut spans = Vec::new();
    let mut rest = text;
    loop {
        let bold_pos = rest.find("**");
        let italic_pos = rest.find('*');
        match (bold_pos, italic_pos) {
            (Some(b), Some(i)) if b == i => {
                // "**" matched first at this position -- treat as bold.
                let (before, after) = rest.split_at(b);
                if !before.is_empty() {
                    spans.push(Span { text: before.to_string(), bold: false, italic: false });
                }
                let after = &after[2..];
                if let Some(end) = after.find("**") {
                    spans.push(Span { text: after[..end].to_string(), bold: true, italic: false });
                    rest = &after[end + 2..];
                } else {
                    spans.push(Span { text: format!("**{after}"), bold: false, italic: false });
                    rest = "";
                }
            }
            (_, Some(i)) => {
                let (before, after) = rest.split_at(i);
                if !before.is_empty() {
                    spans.push(Span { text: before.to_string(), bold: false, italic: false });
                }
                let after = &after[1..];
                if let Some(end) = after.find('*') {
                    spans.push(Span { text: after[..end].to_string(), bold: false, italic: true });
                    rest = &after[end + 1..];
                } else {
                    spans.push(Span { text: format!("*{after}"), bold: false, italic: false });
                    rest = "";
                }
            }
            _ => {
                if !rest.is_empty() {
                    spans.push(Span { text: rest.to_string(), bold: false, italic: false });
                }
                break;
            }
        }
        if rest.is_empty() {
            break;
        }
    }
    spans
}

fn parse_line(line: &str) -> Line {
    if let Some(stripped) = line.strip_prefix("# ") {
        Line::Heading(parse_inline(stripped))
    } else if let Some(stripped) = line.strip_prefix("- ") {
        Line::Bullet(parse_inline(stripped))
    } else {
        Line::Paragraph(parse_inline(line))
    }
}

pub fn to_docx(project: &Project, out_path: &str) -> std::io::Result<()> {
    let mut docx = Docx::new();
    docx = docx.add_paragraph(
        Paragraph::new().add_run(Run::new().add_text(&project.title).size(48).bold()),
    );

    for chapter in &project.chapters {
        docx = docx.add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(&chapter.title)
                    .size(32)
                    .bold()
                    .fonts(RunFonts::new().ascii("Georgia")),
            ),
        );
        for raw_line in chapter.text().lines() {
            let line = parse_line(raw_line);
            // docx_rs::Run::size wants usize, not u32 (confirmed by the
            // compiler against docx-rs 0.4.22's actual signature).
            let (spans, prefix, size) = match &line {
                Line::Heading(s) => (s, "", 28usize),
                Line::Bullet(s) => (s, "\u{2022} ", 24usize),
                Line::Paragraph(s) => (s, "", 24usize),
            };
            let mut paragraph = Paragraph::new();
            if !prefix.is_empty() {
                paragraph = paragraph.add_run(Run::new().add_text(prefix).size(size));
            }
            for span in spans {
                let mut run = Run::new().add_text(&span.text).size(size);
                if span.bold {
                    run = run.bold();
                }
                if span.italic {
                    run = run.italic();
                }
                paragraph = paragraph.add_run(run);
            }
            docx = docx.add_paragraph(paragraph);
        }
    }

    let file = std::fs::File::create(out_path)?;
    docx.build()
        .pack(file)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))
}

// printpdf::Mm wraps f32, not f64 (confirmed by the compiler against
// printpdf 0.7.0's actual definition) -- every measurement here is f32
// to match, rather than casting at each call site.
const PAGE_WIDTH_MM: f32 = 210.0; // A4
const PAGE_HEIGHT_MM: f32 = 297.0;
const MARGIN_MM: f32 = 20.0;
const FONT_SIZE: f32 = 12.0;
const LINE_HEIGHT_MM: f32 = 6.0;
const CHARS_PER_LINE: usize = 90; // rough monospace-equivalent wrap width

/// Minimal but real pagination: wrap each paragraph to CHARS_PER_LINE,
/// start a new page when the cursor runs past the bottom margin. Bold/
/// italic markers affect font *size* (headings) but printpdf's built-in
/// fonts don't give us an easy bold/italic variant switch per span, so
/// inline bold/italic render as the same weight here -- a real variant
/// swap (TimesRomanBold, etc.) is a good follow-up, flagged in README.
pub fn to_pdf(project: &Project, out_path: &str) -> std::io::Result<()> {
    let (doc, page1, layer1) = PdfDocument::new(
        &project.title,
        Mm(PAGE_WIDTH_MM),
        Mm(PAGE_HEIGHT_MM),
        "Layer 1",
    );
    let font = doc
        .add_builtin_font(BuiltinFont::TimesRoman)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?;

    let mut page = page1;
    let mut layer = doc.get_page(page).get_layer(layer1);
    let mut y = PAGE_HEIGHT_MM - MARGIN_MM;

    // PdfDocument::new returns a PdfDocumentReference (the handle with
    // add_page/get_page on it), not a PdfDocument directly -- the
    // compiler caught this mismatch against printpdf 0.7.0.
    let mut write_line = |doc: &PdfDocumentReference,
                          page: &mut printpdf::PdfPageIndex,
                          layer: &mut printpdf::PdfLayerReference,
                          y: &mut f32,
                          text: &str,
                          size: f32| {
        if *y < MARGIN_MM {
            let (new_page, new_layer) =
                doc.add_page(Mm(PAGE_WIDTH_MM), Mm(PAGE_HEIGHT_MM), "Layer 1");
            *page = new_page;
            *layer = doc.get_page(*page).get_layer(new_layer);
            *y = PAGE_HEIGHT_MM - MARGIN_MM;
        }
        layer.use_text(text, size, Mm(MARGIN_MM), Mm(*y), &font);
        *y -= LINE_HEIGHT_MM;
    };

    write_line(&doc, &mut page, &mut layer, &mut y, &project.title, 20.0);
    y -= LINE_HEIGHT_MM;

    for chapter in &project.chapters {
        write_line(&doc, &mut page, &mut layer, &mut y, &chapter.title, 16.0);
        y -= LINE_HEIGHT_MM / 2.0;
        for raw_line in chapter.text().lines() {
            let line = parse_line(raw_line);
            let (plain, size, prefix): (String, f32, &str) = match &line {
                Line::Heading(spans) => (join_spans(spans), 16.0, ""),
                Line::Bullet(spans) => (join_spans(spans), FONT_SIZE, "\u{2022} "),
                Line::Paragraph(spans) => (join_spans(spans), FONT_SIZE, ""),
            };
            let full = format!("{prefix}{plain}");
            for wrapped in wrap(&full, CHARS_PER_LINE) {
                write_line(&doc, &mut page, &mut layer, &mut y, &wrapped, size);
            }
        }
        y -= LINE_HEIGHT_MM;
    }

    let file = std::fs::File::create(out_path)?;
    let mut writer = std::io::BufWriter::new(file);
    doc.save(&mut writer)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?;
    writer.flush()
}

fn join_spans(spans: &[Span]) -> String {
    spans.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join("")
}

fn wrap(text: &str, width: usize) -> Vec<String> {
    if text.is_empty() {
        return vec![String::new()];
    }
    let mut lines = Vec::new();
    let mut current = String::new();
    for word in text.split_whitespace() {
        if current.len() + word.len() + 1 > width && !current.is_empty() {
            lines.push(std::mem::take(&mut current));
        }
        if !current.is_empty() {
            current.push(' ');
        }
        current.push_str(word);
    }
    if !current.is_empty() {
        lines.push(current);
    }
    lines
}

/// Royal Road's own editor expects plain prose, so markers are stripped
/// back out rather than pasted in literally.
pub fn to_royalroad_paste(project: &Project, chapter_index: usize) -> String {
    project.chapters[chapter_index]
        .text()
        .lines()
        .map(|line| join_spans(&parse_line(line).into_spans()))
        .collect::<Vec<_>>()
        .join("\n")
}

impl Line {
    fn into_spans(self) -> Vec<Span> {
        match self {
            Line::Heading(s) | Line::Bullet(s) | Line::Paragraph(s) => s,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bold_and_italic() {
        let spans = parse_inline("plain **bold** and *italic* text");
        assert!(spans.iter().any(|s| s.bold && s.text == "bold"));
        assert!(spans.iter().any(|s| s.italic && s.text == "italic"));
    }

    #[test]
    fn parses_heading_and_bullet_lines() {
        assert!(matches!(parse_line("# Chapter One"), Line::Heading(_)));
        assert!(matches!(parse_line("- a thread"), Line::Bullet(_)));
        assert!(matches!(parse_line("plain text"), Line::Paragraph(_)));
    }
}
