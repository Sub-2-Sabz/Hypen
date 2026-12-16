//! hypen-export: write a Project out to .docx / .pdf.
//! Royal Road has no upload API, so there's a third path: format the
//! chapter as the plain text Royal Road's editor expects, and the
//! Flutter side opens the upload page for the user to paste it in.
//! ".doc"/".word" in the brief both mean this same .docx writer --
//! the legacy binary .doc format has no good pure-Rust writer, and
//! every modern "Word" install opens .docx natively.

use docx_rs::{Docx, Paragraph, Run, RunFonts};
use hypen_core::Project;
use printpdf::{BuiltinFont, Mm, PdfDocument};
use std::io::Write;

pub fn to_docx(project: &Project, out_path: &str) -> std::io::Result<()> {
    let mut docx = Docx::new();
    docx = docx.add_paragraph(
        Paragraph::new()
            .add_run(Run::new().add_text(&project.title).size(48).bold())
            .page_break_before(false),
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
        for line in chapter.text().lines() {
            docx = docx.add_paragraph(Paragraph::new().add_run(Run::new().add_text(line)));
        }
    }

    let file = std::fs::File::create(out_path)?;
    docx.build()
        .pack(file)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))
}

const PAGE_WIDTH_MM: f64 = 210.0; // A4
const PAGE_HEIGHT_MM: f64 = 297.0;
const MARGIN_MM: f64 = 20.0;
const FONT_SIZE: f64 = 12.0;
const LINE_HEIGHT_MM: f64 = 6.0;
const CHARS_PER_LINE: usize = 90; // rough monospace-equivalent wrap width

/// Minimal but real pagination: wrap each paragraph to CHARS_PER_LINE,
/// start a new page when the cursor runs past the bottom margin. No
/// kerning-aware wrapping yet -- good enough for a draft export, not
/// a typeset one.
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

    let mut write_line = |doc: &PdfDocument,
                          page: &mut printpdf::PdfPageIndex,
                          layer: &mut printpdf::PdfLayerReference,
                          y: &mut f64,
                          text: &str,
                          size: f64| {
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
        for paragraph in chapter.text().lines() {
            for wrapped in wrap(paragraph, CHARS_PER_LINE) {
                write_line(&doc, &mut page, &mut layer, &mut y, &wrapped, FONT_SIZE);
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

pub fn to_royalroad_paste(project: &Project, chapter_index: usize) -> String {
    project.chapters[chapter_index].text()
}
