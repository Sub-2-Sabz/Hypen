use crate::doc::*;

fn text(s: &str) -> String {
    let mut o = String::new();
    for c in s.chars() {
        match c {
            '\\' | '{' | '}' => {
                o.push('\\');
                o.push(c);
            }
            '\n' => o.push_str("\\line "),
            '\t' => o.push_str("\\tab "),
            c if c.is_ascii() && !c.is_control() => o.push(c),
            c => {
                let mut buf = [0u16; 2];
                for u in c.encode_utf16(&mut buf) {
                    o.push_str(&format!("\\u{}?", *u as i16));
                }
            }
        }
    }
    o
}

struct Tables {
    fonts: Vec<String>,
    colors: Vec<String>,
}

impl Tables {
    fn index(list: &mut Vec<String>, v: &str) -> usize {
        match list.iter().position(|x| x == v) {
            Some(i) => i,
            None => {
                list.push(v.to_string());
                list.len() - 1
            }
        }
    }
}

fn runs(rs: &[Run], t: &mut Tables) -> String {
    let mut o = String::new();
    for r in rs {
        let s = &r.style;
        let mut c = String::new();
        for (on, w) in [(s.bold, "\\b"), (s.italic, "\\i"), (s.underline, "\\ul"), (s.strike, "\\strike"), (s.sup, "\\super"), (s.sub, "\\sub")] {
            if on {
                c += w;
            }
        }
        if let Some(f) = &s.font {
            c += &format!("\\f{}", Tables::index(&mut t.fonts, f));
        }
        if let Some(n) = s.size {
            c += &format!("\\fs{}", n * 2);
        }
        if let Some(v) = &s.color {
            c += &format!("\\cf{}", Tables::index(&mut t.colors, v) + 1);
        }
        if let Some(v) = &s.highlight {
            let i = Tables::index(&mut t.colors, v) + 1;
            c += &format!("\\chcbpat{i}\\cb{i}");
        }
        let body = format!("{{{c} {}}}", text(&r.text));
        match &s.link {
            Some(url) => o += &format!("{{\\field{{\\*\\fldinst HYPERLINK \"{}\"}}{{\\fldrslt {body}}}}}", text(&url.replace('"', "%22"))),
            None => o += &body,
        }
    }
    o
}

fn block(b: &Block, t: &mut Tables, number: &mut usize) -> String {
    if !matches!(b, Block::Text { kind: Kind::Numbered(_), .. }) {
        *number = 0;
    }
    match b {
        Block::Text { kind, align, runs: rs } => {
            let al = match align {
                Align::Left => "\\ql",
                Align::Center => "\\qc",
                Align::Right => "\\qr",
                Align::Justify => "\\qj",
            };
            let body = runs(rs, t);
            match kind {
                Kind::Paragraph => format!("\\pard{al}\\sa160 {body}\\par\n"),
                Kind::Heading(n) => format!("\\pard{al}\\keepn\\sb240\\sa160{{\\b\\fs{} {body}}}\\par\n", 40u32.saturating_sub(*n as u32 * 4).max(24)),
                Kind::Quote => format!("\\pard{al}\\li720\\ri720\\sa160{{\\i {body}}}\\par\n"),
                Kind::Bullet(d) => format!("\\pard{al}\\fi-360\\li{}\\sa60 \\u8226?\\tab {body}\\par\n", 720 * (*d as u32 + 1)),
                Kind::Numbered(d) => {
                    *number += 1;
                    format!("\\pard{al}\\fi-360\\li{}\\sa60 {number}.\\tab {body}\\par\n", 720 * (*d as u32 + 1))
                }
            }
        }
        Block::Table(rows) => {
            let cols = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
            let mut o = String::new();
            for row in rows {
                o += "\\trowd\\trgaph100";
                for i in 1..=cols {
                    o += &format!("\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx{}", 9000 * i / cols);
                }
                for i in 0..cols {
                    let inner = row.get(i).map(|c| runs(c, t)).unwrap_or_default();
                    o += &format!("\\pard\\intbl {inner}\\cell ");
                }
                o += "\\row\n";
            }
            o
        }
        Block::Image { jpeg, width, height } => {
            let hex: String = jpeg.iter().map(|b| format!("{b:02x}")).collect();
            let w = (*width).min(600);
            let h = *height as u64 * w as u64 / (*width).max(1) as u64;
            let (pw, ph, _) = jpeg_size(jpeg).unwrap_or((*width, *height, 3));
            format!("\\pard\\qc{{\\pict\\jpegblip\\picw{pw}\\pich{ph}\\picwgoal{}\\pichgoal{} {hex}}}\\par\n", w * 15, h * 15)
        }
        Block::PageBreak => "\\page\n".into(),
        Block::Rule => "\\pard\\qc\\sa160 * * *\\par\n".into(),
    }
}

pub fn build(book: &Book) -> Vec<u8> {
    let mut t = Tables { fonts: vec!["Georgia".into()], colors: Vec::new() };
    let mut body = String::new();
    let mut number = 0;
    if book.chapters.len() > 1 {
        body += &format!("\\pard\\qc\\sb2800{{\\b\\fs56 {}}}\\par\\pard\\qc {}\\par\n", text(&book.title), text(&book.author));
    }
    for (i, ch) in book.chapters.iter().enumerate() {
        if i > 0 || book.chapters.len() > 1 {
            body += "\\page\n";
        }
        body += &format!("\\pard\\keepn\\sa240{{\\b\\fs36 {}}}\\par\n", text(&ch.title));
        for b in &ch.blocks {
            body += &block(b, &mut t, &mut number);
        }
    }
    let fonts: String = t.fonts.iter().enumerate().map(|(i, f)| format!("{{\\f{i} {};}}", text(f))).collect();
    let colors: String = t
        .colors
        .iter()
        .map(|c| {
            let v = u32::from_str_radix(c, 16).unwrap_or(0);
            format!("\\red{}\\green{}\\blue{};", v >> 16, (v >> 8) & 255, v & 255)
        })
        .collect();
    format!("{{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{{\\fonttbl{fonts}}}{{\\colortbl;{colors}}}\\paperw11906\\paperh16838\\margl1440\\margr1440\\margt1440\\margb1440{{\\footer\\pard\\qc\\chpgn\\par}}\\fs24\n{body}}}").into_bytes()
}
