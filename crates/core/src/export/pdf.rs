//! A4 PDF with the built-in Times family (Latin text only).
use super::widths;
use crate::doc::*;

const W: f32 = 595.0;
const H: f32 = 842.0;
const M: f32 = 72.0;
const TEXT_W: f32 = W - 2.0 * M;

fn winansi(c: char) -> Option<u8> {
    let u = c as u32;
    if (32..127).contains(&u) || (160..256).contains(&u) {
        return Some(u as u8);
    }
    const HIGH: [(char, u8); 27] = [
        ('€', 128), ('‚', 130), ('ƒ', 131), ('„', 132), ('…', 133), ('†', 134), ('‡', 135), ('ˆ', 136), ('‰', 137),
        ('Š', 138), ('‹', 139), ('Œ', 140), ('Ž', 142), ('‘', 145), ('’', 146), ('“', 147), ('”', 148), ('•', 149),
        ('–', 150), ('—', 151), ('˜', 152), ('™', 153), ('š', 154), ('›', 155), ('œ', 156), ('ž', 158), ('Ÿ', 159),
    ];
    HIGH.iter().find(|h| h.0 == c).map(|h| h.1)
}

#[derive(Clone)]
struct Piece {
    bytes: Vec<u8>,
    font: u8, // 0 regular, 1 bold, 2 italic, 3 bold italic
    size: f32,
    width: f32,
    rise: f32,
    color: Option<String>,
    highlight: Option<String>,
    underline: bool,
    strike: bool,
    space: bool,
}

fn width_of(bytes: &[u8], font: u8, size: f32) -> f32 {
    let t = match font {
        1 => &widths::BOLD,
        2 => &widths::ITALIC,
        3 => &widths::BOLD_ITALIC,
        _ => &widths::REG,
    };
    bytes.iter().map(|&b| t[b.saturating_sub(32) as usize] as f32).sum::<f32>() * size / 1000.0
}

struct Pdf {
    pages: Vec<(Vec<u8>, Vec<usize>)>,
    ops: Vec<u8>,
    used: Vec<usize>,
    images: Vec<(Vec<u8>, u32, u32, u8)>,
    y: f32,
    lost: usize,
}

impl Pdf {
    fn new_page(&mut self) {
        let ops = std::mem::take(&mut self.ops);
        let used = std::mem::take(&mut self.used);
        self.pages.push((ops, used));
        self.y = H - M;
    }
    fn room(&mut self, needed: f32) {
        if self.y - needed < M && self.y < H - M {
            self.new_page();
        }
    }
    fn op(&mut self, s: String) {
        self.ops.extend(s.into_bytes());
        self.ops.push(b'\n');
    }
    fn rgb(c: &str) -> String {
        let v = u32::from_str_radix(c, 16).unwrap_or(0);
        format!("{:.3} {:.3} {:.3}", (v >> 16) as f32 / 255.0, ((v >> 8) & 255) as f32 / 255.0, (v & 255) as f32 / 255.0)
    }

    /// Split runs into measured words, spaces and hard breaks (`None`).
    fn pieces(&mut self, runs: &[Run], size: f32, force_bold: bool, force_italic: bool) -> Vec<Option<Piece>> {
        let mut out = Vec::new();
        for r in runs {
            let s = &r.style;
            let font = (s.bold || force_bold) as u8 + 2 * (s.italic || force_italic) as u8;
            let mut sz = s.size.map(|n| n as f32).unwrap_or(size);
            let mut rise = 0.0;
            if s.sup || s.sub {
                rise = if s.sup { sz * 0.33 } else { -sz * 0.18 };
                sz *= 0.65;
            }
            let mut cur: Vec<u8> = Vec::new();
            let emit = |cur: &mut Vec<u8>, space: bool, out: &mut Vec<Option<Piece>>| {
                if cur.is_empty() {
                    return;
                }
                let bytes = std::mem::take(cur);
                out.push(Some(Piece {
                    width: width_of(&bytes, font, sz),
                    bytes,
                    font,
                    size: sz,
                    rise,
                    color: s.color.clone().or_else(|| s.link.as_ref().map(|_| "1a4fa0".into())),
                    highlight: s.highlight.clone(),
                    underline: s.underline || s.link.is_some(),
                    strike: s.strike,
                    space,
                }));
            };
            for c in r.text.chars() {
                match c {
                    '\n' => {
                        emit(&mut cur, false, &mut out);
                        out.push(None);
                    }
                    ' ' | '\t' => {
                        emit(&mut cur, false, &mut out);
                        cur.extend(std::iter::repeat_n(b' ', if c == '\t' { 4 } else { 1 }));
                        emit(&mut cur, true, &mut out);
                    }
                    c => match winansi(c) {
                        Some(b) => cur.push(b),
                        None => {
                            self.lost += 1;
                            cur.push(b'?');
                        }
                    },
                }
            }
            emit(&mut cur, false, &mut out);
        }
        out
    }

    fn draw_line(&mut self, line: &[Piece], x0: f32, width: f32, align: Align, last: bool, base: f32) {
        let mut end = line.len();
        while end > 0 && line[end - 1].space {
            end -= 1;
        }
        let line = &line[..end];
        let used: f32 = line.iter().map(|p| p.width).sum();
        let spaces = line.iter().filter(|p| p.space).count();
        let stretch = if align == Align::Justify && !last && spaces > 0 { (width - used) / spaces as f32 } else { 0.0 };
        let mut x = x0
            + match align {
                Align::Center => (width - used) / 2.0,
                Align::Right => width - used,
                _ => 0.0,
            };
        for p in line {
            let w = p.width + if p.space { stretch } else { 0.0 };
            if let Some(h) = &p.highlight {
                self.op(format!("{} rg {x:.2} {:.2} {w:.2} {:.2} re f", Self::rgb(h), base - p.size * 0.22, p.size * 1.1));
            }
            let color = p.color.as_deref().map(Self::rgb).unwrap_or_else(|| "0 0 0".into());
            if !p.space {
                let mut s = format!("BT /F{} {:.1} Tf {color} rg {x:.2} {:.2} Td (", p.font, p.size, base + p.rise).into_bytes();
                for &b in &p.bytes {
                    if matches!(b, b'(' | b')' | b'\\') {
                        s.push(b'\\');
                    }
                    s.push(b);
                }
                s.extend(b") Tj ET\n");
                self.ops.extend(s);
            }
            if p.underline {
                self.op(format!("{color} rg {x:.2} {:.2} {w:.2} 0.6 re f", base - p.size * 0.12));
            }
            if p.strike {
                self.op(format!("{color} rg {x:.2} {:.2} {w:.2} 0.6 re f", base + p.size * 0.28));
            }
            x += w;
        }
    }

    fn wrap(pieces: &[Option<Piece>], width: f32) -> Vec<(Vec<Piece>, bool)> {
        let mut lines = Vec::new();
        let mut line: Vec<Piece> = Vec::new();
        let mut used = 0.0;
        for p in pieces {
            let Some(p) = p else {
                lines.push((std::mem::take(&mut line), true));
                used = 0.0;
                continue;
            };
            if !p.space && used + p.width > width && !line.is_empty() {
                // Keep a word made of several styled pieces together.
                let cut = line.iter().rposition(|q| q.space).map(|i| i + 1).unwrap_or(line.len());
                let rest = line.split_off(cut);
                lines.push((std::mem::take(&mut line), false));
                used = rest.iter().map(|q| q.width).sum();
                line = rest;
            }
            let mut p = p.clone();
            // Hard-split anything longer than a whole line.
            while !p.space && used + p.width > width && p.bytes.len() > 1 && p.width > width {
                let mut n = 1;
                while n + 1 < p.bytes.len() && used + width_of(&p.bytes[..n + 1], p.font, p.size) <= width {
                    n += 1;
                }
                let mut head = p.clone();
                head.bytes.truncate(n);
                head.width = width_of(&head.bytes, head.font, head.size);
                line.push(head);
                lines.push((std::mem::take(&mut line), false));
                used = 0.0;
                p.bytes.drain(..n);
                p.width = width_of(&p.bytes, p.font, p.size);
            }
            used += p.width;
            line.push(p);
        }
        lines.push((line, true));
        lines
    }

    fn line_height(line: &[Piece], size: f32) -> f32 {
        line.iter().map(|p| p.size).fold(size, f32::max) * 1.45
    }

    fn paragraph(&mut self, runs: &[Run], size: f32, indent: f32, align: Align, bold: bool, italic: bool, marker: Option<String>) {
        let pieces = self.pieces(runs, size, bold, italic);
        let width = TEXT_W - indent;
        for (i, (line, last)) in Self::wrap(&pieces, width).into_iter().enumerate() {
            let lh = Self::line_height(&line, size);
            self.room(lh);
            self.y -= lh;
            let base = self.y + lh * 0.28;
            if let (0, Some(m)) = (i, &marker) {
                let mr = [Run { text: m.clone(), style: Default::default() }];
                let p: Vec<Piece> = self.pieces(&mr, size, false, false).into_iter().flatten().collect();
                self.draw_line(&p, M + indent - 18.0, 18.0, Align::Left, true, base);
            }
            self.draw_line(&line, M + indent, width, align, last, base);
        }
        self.y -= size * 0.55;
    }

    fn table(&mut self, rows: &[Vec<Vec<Run>>]) {
        let cols = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
        let cw = TEXT_W / cols as f32;
        for row in rows {
            let cells: Vec<Vec<(Vec<Piece>, bool)>> = row
                .iter()
                .map(|c| {
                    let p = self.pieces(c, 10.0, false, false);
                    Self::wrap(&p, (cw - 8.0).max(10.0))
                })
                .collect();
            let total = cells.iter().map(Vec::len).max().unwrap_or(1);
            let lh = 14.5;
            let mut done = 0;
            while done < total {
                self.room(lh + 8.0);
                let fit = (((self.y - M - 8.0) / lh).floor().max(1.0) as usize).min(total - done);
                let height = fit as f32 * lh + 8.0;
                for i in 0..cols {
                    let x = M + i as f32 * cw;
                    self.op(format!("0.5 G 0.5 w {x:.2} {:.2} {cw:.2} {height:.2} re S", self.y - height));
                    for (n, (line, _)) in cells.get(i).into_iter().flatten().skip(done).take(fit).enumerate() {
                        self.draw_line(line, x + 4.0, cw - 8.0, Align::Left, true, self.y - 4.0 - lh * (n as f32 + 0.75));
                    }
                }
                self.y -= height;
                done += fit;
            }
        }
        self.y -= 10.0;
    }

    fn image(&mut self, jpeg: &[u8], width: u32) {
        let Some((pw, ph, comps)) = jpeg_size(jpeg) else { return };
        let mut w = (width as f32 * 0.75).min(TEXT_W);
        let mut h = w * ph as f32 / pw.max(1) as f32;
        let max = H - 2.0 * M;
        if h > max {
            w *= max / h;
            h = max;
        }
        self.room(h);
        self.y -= h;
        let idx = self.images.len();
        self.images.push((jpeg.to_vec(), pw, ph, comps));
        self.used.push(idx);
        self.op(format!("q {w:.2} 0 0 {h:.2} {:.2} {:.2} cm /I{idx} Do Q", M + (TEXT_W - w) / 2.0, self.y));
        self.y -= 10.0;
    }

    fn block(&mut self, b: &Block, number: &mut usize) {
        if !matches!(b, Block::Text { kind: Kind::Numbered(_), .. }) {
            *number = 0;
        }
        match b {
            Block::Text { kind, align, runs } => match kind {
                Kind::Paragraph => self.paragraph(runs, 12.0, 0.0, *align, false, false, None),
                Kind::Heading(n) => {
                    let size = (22.0 - *n as f32 * 3.0).max(12.0);
                    self.room(size * 4.0);
                    self.paragraph(runs, size, 0.0, *align, true, false, None)
                }
                Kind::Quote => self.paragraph(runs, 12.0, 36.0, *align, false, true, None),
                Kind::Bullet(d) => self.paragraph(runs, 12.0, 24.0 * (*d as f32 + 1.0), *align, false, false, Some("•".into())),
                Kind::Numbered(d) => {
                    *number += 1;
                    self.paragraph(runs, 12.0, 24.0 * (*d as f32 + 1.0), *align, false, false, Some(format!("{number}.")))
                }
            },
            Block::Table(rows) => self.table(rows),
            Block::Image { jpeg, width, .. } => self.image(jpeg, *width),
            Block::PageBreak => self.new_page(),
            Block::Rule => {
                let r = [Run { text: "* * *".into(), style: Default::default() }];
                self.paragraph(&r, 12.0, 0.0, Align::Center, false, false, None);
            }
        }
    }

    fn finish(mut self, title: &str) -> Vec<u8> {
        self.new_page();
        let total = self.pages.len();
        // Objects: 1 catalog, 2 page tree, 3-6 fonts, 7 info, images, then page/content pairs.
        let img0 = 8;
        let page0 = img0 + self.images.len();
        let mut objs: Vec<Vec<u8>> = Vec::new();
        objs.push(b"<< /Type /Catalog /Pages 2 0 R >>".to_vec());
        let kids: String = (0..total).map(|i| format!("{} 0 R ", page0 + 2 * i)).collect();
        objs.push(format!("<< /Type /Pages /Kids [{kids}] /Count {total} >>").into_bytes());
        for name in ["Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic"] {
            objs.push(format!("<< /Type /Font /Subtype /Type1 /BaseFont /{name} /Encoding /WinAnsiEncoding >>").into_bytes());
        }
        let hex: String = title.encode_utf16().map(|u| format!("{u:04X}")).collect();
        objs.push(format!("<< /Title <FEFF{hex}> /Producer (HyPen) >>").into_bytes());
        for (data, w, h, comps) in &self.images {
            let space = match comps {
                1 => "/DeviceGray",
                4 => "/DeviceCMYK",
                _ => "/DeviceRGB",
            };
            let mut o = format!("<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace {space} /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n", data.len()).into_bytes();
            o.extend(data);
            o.extend(b"\nendstream");
            objs.push(o);
        }
        let pages = std::mem::take(&mut self.pages);
        for (i, (mut ops, used)) in pages.into_iter().enumerate() {
            let n = (i + 1).to_string();
            let x = W / 2.0 - width_of(n.as_bytes(), 0, 10.0) / 2.0;
            ops.extend(format!("BT /F0 10 Tf 0 g {x:.2} 40 Td ({n}) Tj ET\n").into_bytes());
            let xobj: String = used.iter().map(|k| format!("/I{k} {} 0 R ", img0 + k)).collect();
            objs.push(format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Resources << /Font << /F0 3 0 R /F1 4 0 R /F2 5 0 R /F3 6 0 R >> /XObject << {xobj}>> >> /Contents {} 0 R >>", page0 + 2 * i + 1).into_bytes());
            let mut c = format!("<< /Length {} >>\nstream\n", ops.len()).into_bytes();
            c.extend(ops);
            c.extend(b"\nendstream");
            objs.push(c);
        }
        let mut out = b"%PDF-1.5\n%\xE2\xE3\xCF\xD3\n".to_vec();
        let mut offsets = Vec::new();
        for (i, o) in objs.iter().enumerate() {
            offsets.push(out.len());
            out.extend(format!("{} 0 obj\n", i + 1).into_bytes());
            out.extend(o);
            out.extend(b"\nendobj\n");
        }
        let xref = out.len();
        out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1).into_bytes());
        for o in offsets {
            out.extend(format!("{o:010} 00000 n \n").into_bytes());
        }
        out.extend(format!("trailer\n<< /Size {} /Root 1 0 R /Info 7 0 R >>\nstartxref\n{xref}\n%%EOF\n", objs.len() + 1).into_bytes());
        out
    }
}

pub fn build(book: &Book) -> (Vec<u8>, usize) {
    let mut p = Pdf { pages: Vec::new(), ops: Vec::new(), used: Vec::new(), images: Vec::new(), y: H - M, lost: 0 };
    let run = |t: &str| [Run { text: t.to_string(), style: Default::default() }];
    if book.chapters.len() > 1 {
        p.y = H * 0.66;
        p.paragraph(&run(&book.title), 30.0, 0.0, Align::Center, true, false, None);
        p.paragraph(&run(&book.author), 14.0, 0.0, Align::Center, false, true, None);
    }
    let mut number = 0;
    for (i, ch) in book.chapters.iter().enumerate() {
        if i > 0 || book.chapters.len() > 1 {
            p.new_page();
        }
        p.paragraph(&run(&ch.title), 20.0, 0.0, Align::Left, true, false, None);
        p.y -= 12.0;
        for b in &ch.blocks {
            p.block(b, &mut number);
        }
    }
    let lost = p.lost;
    (p.finish(&book.title), lost)
}
