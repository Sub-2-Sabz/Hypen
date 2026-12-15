//! Book export. Chapter HTML from the editor is parsed once into a small block
//! model, then rendered to each format.

use base64::{engine::general_purpose::STANDARD, Engine};
use scraper::{ElementRef, Html, Selector};
use serde::{Deserialize, Serialize};

#[derive(Clone, Default)]
struct Run {
    text: String,
    b: bool,
    i: bool,
    u: bool,
    s: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    P,
    H(u8),
    Quote,
    Li(Option<usize>), // Some(n) = ordered item n
    Rule,
}

#[derive(Clone)]
struct Block {
    kind: Kind,
    align: u8, // 0 left 1 center 2 right 3 justify
    runs: Vec<Run>,
}

#[derive(Deserialize)]
pub struct Chapter {
    title: String,
    html: String,
}

#[derive(Deserialize)]
pub struct ExportReq {
    title: String,
    #[serde(default)]
    author: String,
    format: String,
    chapters: Vec<Chapter>,
}

#[derive(Serialize)]
pub struct ExportOut {
    filename: String,
    mime: String,
    data: String, // base64
}

struct Book {
    title: String,
    author: String,
    chapters: Vec<(String, Vec<Block>)>,
}

// ---------- parsing ----------

fn align_of(e: &ElementRef) -> u8 {
    let st = e.value().attr("style").unwrap_or("");
    if st.contains("text-align: center") || st.contains("text-align:center") {
        1
    } else if st.contains("text-align: right") || st.contains("text-align:right") {
        2
    } else if st.contains("text-align: justify") || st.contains("text-align:justify") {
        3
    } else {
        0
    }
}

fn inline(el: ElementRef, st: &Run, out: &mut Vec<Run>) {
    for c in el.children() {
        if let Some(t) = c.value().as_text() {
            let mut r = st.clone();
            r.text = t.text.to_string();
            out.push(r);
        } else if let Some(e) = ElementRef::wrap(c) {
            let mut n = st.clone();
            match e.value().name() {
                "br" => {
                    let mut r = st.clone();
                    r.text = "\n".into();
                    out.push(r);
                    continue;
                }
                "strong" | "b" => n.b = true,
                "em" | "i" => n.i = true,
                "u" => n.u = true,
                "s" | "strike" | "del" => n.s = true,
                _ => {}
            }
            inline(e, &n, out);
        }
    }
}

fn blocks(el: ElementRef, quote: bool, out: &mut Vec<Block>) {
    let base = Run::default();
    for c in el.children() {
        let Some(e) = ElementRef::wrap(c) else { continue };
        let name = e.value().name();
        match name {
            "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                let mut runs = vec![];
                inline(e, &base, &mut runs);
                let kind = match name {
                    "p" if quote => Kind::Quote,
                    "p" => Kind::P,
                    h => Kind::H(h[1..].parse().unwrap_or(2)),
                };
                out.push(Block { kind, align: align_of(&e), runs });
            }
            "blockquote" => blocks(e, true, out),
            "ul" | "ol" => {
                let mut n = 0;
                for li in e.children().filter_map(ElementRef::wrap).filter(|x| x.value().name() == "li") {
                    n += 1;
                    let mut runs = vec![];
                    inline(li, &base, &mut runs);
                    let kind = Kind::Li(if name == "ol" { Some(n) } else { None });
                    out.push(Block { kind, align: 0, runs });
                }
            }
            "hr" => out.push(Block { kind: Kind::Rule, align: 1, runs: vec![] }),
            "table" => {
                let tr = Selector::parse("tr").unwrap();
                for row in e.select(&tr) {
                    let cells: Vec<String> = row
                        .children()
                        .filter_map(ElementRef::wrap)
                        .map(|c| c.text().collect::<String>().trim().to_string())
                        .collect();
                    let mut r = Run::default();
                    r.text = cells.join("\t");
                    out.push(Block { kind: Kind::P, align: 0, runs: vec![r] });
                }
            }
            _ => {
                let mut runs = vec![];
                inline(e, &base, &mut runs);
                if runs.iter().any(|r| !r.text.trim().is_empty()) {
                    out.push(Block { kind: Kind::P, align: 0, runs });
                }
            }
        }
    }
}

fn parse(html: &str) -> Vec<Block> {
    let frag = Html::parse_fragment(html);
    let mut out = vec![];
    blocks(frag.root_element(), false, &mut out);
    out
}

fn plain(b: &Block) -> String {
    b.runs.iter().map(|r| r.text.as_str()).collect()
}

// ---------- renderers ----------

fn to_txt(bk: &Book) -> String {
    let mut s = format!("{}\n{}\n", bk.title, if bk.author.is_empty() { String::new() } else { format!("by {}", bk.author) });
    for (t, bl) in &bk.chapters {
        s += &format!("\n\n{}\n{}\n\n", t, "=".repeat(t.chars().count().min(60)));
        for b in bl {
            s += &match b.kind {
                Kind::Rule => "* * *".to_string(),
                Kind::Li(Some(n)) => format!("{n}. {}", plain(b)),
                Kind::Li(None) => format!("- {}", plain(b)),
                Kind::Quote => format!("    {}", plain(b)),
                _ => plain(b),
            };
            s += "\n\n";
        }
    }
    s
}

fn to_md(bk: &Book) -> String {
    let mut s = format!("# {}\n\n", bk.title);
    if !bk.author.is_empty() {
        s += &format!("*by {}*\n\n", bk.author);
    }
    for (t, bl) in &bk.chapters {
        s += &format!("\n## {t}\n\n");
        for b in bl {
            let mut line = String::new();
            for r in &b.runs {
                let mut t = r.text.replace('\n', "  \n");
                if r.s { t = format!("~~{t}~~"); }
                if r.u { t = format!("<u>{t}</u>"); }
                if r.b { t = format!("**{t}**"); }
                if r.i { t = format!("*{t}*"); }
                line += &t;
            }
            s += &match b.kind {
                Kind::H(n) => format!("{} {line}", "#".repeat((n as usize + 2).min(6))),
                Kind::Quote => format!("> {line}"),
                Kind::Li(Some(n)) => format!("{n}. {line}"),
                Kind::Li(None) => format!("- {line}"),
                Kind::Rule => "---".into(),
                Kind::P => line,
            };
            s += "\n\n";
        }
    }
    s
}

fn esc_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn to_html(bk: &Book, raw: &[Chapter]) -> String {
    let mut s = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>{t}</title><style>\
body{{font-family:Georgia,serif;max-width:40em;margin:3em auto;line-height:1.6;padding:0 1em}}\
h1,h2{{text-align:center}}section{{page-break-before:always}}hr{{border:0;text-align:center}}hr:after{{content:'* * *'}}\
</style></head><body><h1>{t}</h1><p style=\"text-align:center\">{a}</p>",
        t = esc_html(&bk.title),
        a = esc_html(&bk.author)
    );
    for c in raw {
        s += &format!("<section><h2>{}</h2>{}</section>", esc_html(&c.title), c.html);
    }
    s + "</body></html>"
}

fn rtf_esc(s: &str) -> String {
    let mut o = String::new();
    for c in s.chars() {
        match c {
            '\\' => o += "\\\\",
            '{' => o += "\\{",
            '}' => o += "\\}",
            '\n' => o += "\\line ",
            '\t' => o += "\\tab ",
            c if (c as u32) < 128 => o.push(c),
            c => {
                let mut buf = [0u16; 2];
                for u in c.encode_utf16(&mut buf) {
                    o += &format!("\\u{}?", *u as i16);
                }
            }
        }
    }
    o
}

fn to_rtf(bk: &Book) -> String {
    let mut s = String::from("{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\froman Times New Roman;}}\\f0\\fs24\n");
    s += &format!("\\pard\\qc\\sa400\\b\\fs48 {}\\b0\\fs24\\par\n", rtf_esc(&bk.title));
    if !bk.author.is_empty() {
        s += &format!("\\pard\\qc {}\\par\n", rtf_esc(&bk.author));
    }
    for (t, bl) in &bk.chapters {
        s += &format!("\\page\\pard\\qc\\sa300\\b\\fs36 {}\\b0\\fs24\\par\n", rtf_esc(t));
        for b in bl {
            let al = ["\\ql", "\\qc", "\\qr", "\\qj"][b.align as usize % 4];
            let (pre, post) = match b.kind {
                Kind::H(_) => ("\\b\\fs30 ", "\\b0\\fs24"),
                _ => ("", ""),
            };
            let indent = match b.kind {
                Kind::Quote => "\\li720 ",
                Kind::Li(_) => "\\li360 ",
                _ => "",
            };
            s += &format!("\\pard{al}\\sa160 {indent}{pre}");
            match b.kind {
                Kind::Li(Some(n)) => s += &format!("{n}. "),
                Kind::Li(None) => s += "\\u8226? ",
                Kind::Rule => s += "* * *",
                _ => {}
            }
            for r in &b.runs {
                let mut o = String::from("{");
                if r.b { o += "\\b"; }
                if r.i { o += "\\i"; }
                if r.u { o += "\\ul"; }
                if r.s { o += "\\strike"; }
                o += &format!(" {}}}", rtf_esc(&r.text));
                s += &o;
            }
            s += &format!("{post}\\par\n");
        }
    }
    s + "}"
}

fn to_docx(bk: &Book) -> Result<Vec<u8>, String> {
    use docx_rs::*;
    let mut d = Docx::new()
        .default_fonts(RunFonts::new().ascii("Times New Roman").hi_ansi("Times New Roman"))
        .default_size(24)
        .add_style(Style::new("Heading1", StyleType::Paragraph).name("Heading 1").bold().size(36))
        .add_style(Style::new("Heading2", StyleType::Paragraph).name("Heading 2").bold().size(30))
        .add_style(Style::new("Heading3", StyleType::Paragraph).name("Heading 3").bold().size(26));
    let aligns = [AlignmentType::Left, AlignmentType::Center, AlignmentType::Right, AlignmentType::Both];

    d = d.add_paragraph(Paragraph::new().align(AlignmentType::Center).add_run(Run::new().add_text(&bk.title).bold().size(56)));
    if !bk.author.is_empty() {
        d = d.add_paragraph(Paragraph::new().align(AlignmentType::Center).add_run(Run::new().add_text(&bk.author)));
    }
    for (t, bl) in &bk.chapters {
        d = d.add_paragraph(Paragraph::new().add_run(Run::new().add_break(BreakType::Page)));
        d = d.add_paragraph(Paragraph::new().style("Heading1").align(AlignmentType::Center).add_run(Run::new().add_text(t)));
        for b in bl {
            let mut p = Paragraph::new().align(aligns[b.align as usize % 4].clone());
            match b.kind {
                Kind::H(n) => p = p.style(&format!("Heading{}", n.clamp(2, 3))),
                Kind::Quote => p = p.indent(Some(720), None, None, None),
                Kind::Li(_) => p = p.indent(Some(360), None, None, None),
                Kind::Rule => {
                    p = p.align(AlignmentType::Center).add_run(Run::new().add_text("* * *"));
                    d = d.add_paragraph(p);
                    continue;
                }
                Kind::P => {}
            }
            match b.kind {
                Kind::Li(Some(n)) => p = p.add_run(Run::new().add_text(format!("{n}. "))),
                Kind::Li(None) => p = p.add_run(Run::new().add_text("• ")),
                _ => {}
            }
            for r in &b.runs {
                let mut run = Run::new();
                for (k, part) in r.text.split('\n').enumerate() {
                    if k > 0 {
                        run = run.add_break(BreakType::TextWrapping);
                    }
                    run = run.add_text(part);
                }
                if r.b { run = run.bold(); }
                if r.i { run = run.italic(); }
                if r.u { run = run.underline("single"); }
                if r.s { run = run.strike(); }
                p = p.add_run(run);
            }
            d = d.add_paragraph(p);
        }
    }
    let mut buf = std::io::Cursor::new(Vec::new());
    d.build().pack(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf.into_inner())
}

// Built-in PDF fonts only cover Latin-1, so typographic characters are folded.
fn fold(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '“' | '”' => "\"".to_string(),
            '‘' | '’' => "'".to_string(),
            '—' => "--".to_string(),
            '–' => "-".to_string(),
            '…' => "...".to_string(),
            '•' => "*".to_string(),
            c if (c as u32) < 256 => c.to_string(),
            _ => "?".to_string(),
        })
        .collect()
}

fn to_pdf(bk: &Book) -> Result<Vec<u8>, String> {
    use printpdf::*;
    const W: f32 = 148.0;
    const H: f32 = 210.0;
    const M: f32 = 18.0;
    const MM: f32 = 0.3528;

    let (doc, p0, l0) = PdfDocument::new(&bk.title, Mm(W), Mm(H), "L");
    let f = |x| doc.add_builtin_font(x).map_err(|e| e.to_string());
    let fonts = [
        f(BuiltinFont::TimesRoman)?,
        f(BuiltinFont::TimesBold)?,
        f(BuiltinFont::TimesItalic)?,
        f(BuiltinFont::TimesBoldItalic)?,
    ];
    let mut layer = doc.get_page(p0).get_layer(l0);
    let mut y = H - M;

    // wraps and draws one paragraph; returns nothing, mutates page state
    let mut para = |doc: &PdfDocumentReference,
                    layer: &mut PdfLayerReference,
                    y: &mut f32,
                    runs: &[Run],
                    size: f32,
                    align: u8,
                    indent: f32,
                    force_bold: bool| {
        let mut words: Vec<(String, usize)> = vec![];
        for r in runs {
            let fi = (r.b || force_bold) as usize + 2 * r.i as usize;
            for w in fold(&r.text).split_whitespace() {
                words.push((w.to_string(), fi));
            }
        }
        let wmm = |w: &str, fi: usize| w.chars().count() as f32 * size * if fi % 2 == 1 { 0.5 } else { 0.46 } * MM;
        let lh = size * 1.45 * MM;
        let maxw = W - 2.0 * M;
        let mut lines: Vec<Vec<(String, usize)>> = vec![vec![]];
        let mut cur = indent;
        for (w, fi) in words {
            let ww = wmm(&w, fi) + size * 0.25 * MM;
            if cur + ww > maxw && !lines.last().unwrap().is_empty() {
                lines.push(vec![]);
                cur = 0.0;
            }
            cur += ww;
            lines.last_mut().unwrap().push((w, fi));
        }
        for (n, line) in lines.iter().enumerate() {
            if *y < M + lh {
                let (p, l) = doc.add_page(Mm(W), Mm(H), "L");
                *layer = doc.get_page(p).get_layer(l);
                *y = H - M;
            }
            let lw: f32 = line.iter().map(|(w, fi)| wmm(w, *fi) + size * 0.25 * MM).sum();
            let start = if n == 0 { indent } else { 0.0 };
            let mut x = M + match align {
                1 => ((maxw - lw) / 2.0).max(0.0),
                2 => (maxw - lw).max(0.0),
                _ => start,
            };
            for (w, fi) in line {
                layer.use_text(w.as_str(), size, Mm(x), Mm(*y), &fonts[*fi]);
                x += wmm(w, *fi) + size * 0.25 * MM;
            }
            *y -= lh;
        }
        *y -= lh * 0.35;
    };

    let r = |t: &str| Run { text: t.into(), ..Default::default() };
    y -= 60.0;
    para(&doc, &mut layer, &mut y, &[r(&bk.title)], 26.0, 1, 0.0, true);
    if !bk.author.is_empty() {
        y -= 8.0;
        para(&doc, &mut layer, &mut y, &[r(&bk.author)], 13.0, 1, 0.0, false);
    }
    for (t, bl) in &bk.chapters {
        let (p, l) = doc.add_page(Mm(W), Mm(H), "L");
        layer = doc.get_page(p).get_layer(l);
        y = H - M - 20.0;
        para(&doc, &mut layer, &mut y, &[r(t)], 18.0, 1, 0.0, true);
        y -= 6.0;
        for b in bl {
            match b.kind {
                Kind::H(_) => para(&doc, &mut layer, &mut y, &b.runs, 14.0, b.align, 0.0, true),
                Kind::Rule => para(&doc, &mut layer, &mut y, &[r("* * *")], 11.0, 1, 0.0, false),
                Kind::Quote => para(&doc, &mut layer, &mut y, &b.runs, 11.0, b.align, 8.0, false),
                Kind::Li(n) => {
                    let mut runs = vec![r(&n.map(|n| format!("{n}.")).unwrap_or("*".into()))];
                    runs.extend(b.runs.clone());
                    para(&doc, &mut layer, &mut y, &runs, 11.0, 0, 4.0, false)
                }
                Kind::P => para(&doc, &mut layer, &mut y, &b.runs, 11.0, b.align, 5.0, false),
            }
        }
    }
    doc.save_to_bytes().map_err(|e| e.to_string())
}

fn clean_name(s: &str) -> String {
    let n: String = s.chars().filter(|c| c.is_alphanumeric() || " ._-".contains(*c)).collect();
    let n = n.trim().to_string();
    if n.is_empty() { "novel".into() } else { n }
}

#[tauri::command]
pub async fn export_book(req: ExportReq) -> Result<ExportOut, String> {
    let book = Book {
        title: req.title.clone(),
        author: req.author.clone(),
        chapters: req.chapters.iter().map(|c| (c.title.clone(), parse(&c.html))).collect(),
    };
    let (ext, mime, bytes): (&str, &str, Vec<u8>) = match req.format.as_str() {
        "docx" => ("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", to_docx(&book)?),
        // Word opens RTF saved with a .doc extension
        "doc" => ("doc", "application/msword", to_rtf(&book).into_bytes()),
        "rtf" => ("rtf", "application/rtf", to_rtf(&book).into_bytes()),
        "pdf" => ("pdf", "application/pdf", to_pdf(&book)?),
        "txt" => ("txt", "text/plain", to_txt(&book).into_bytes()),
        "md" => ("md", "text/markdown", to_md(&book).into_bytes()),
        "html" => ("html", "text/html", to_html(&book, &req.chapters).into_bytes()),
        other => return Err(format!("Unknown format: {other}")),
    };
    Ok(ExportOut {
        filename: format!("{}.{ext}", clean_name(&req.title)),
        mime: mime.into(),
        data: STANDARD.encode(bytes),
    })
}
