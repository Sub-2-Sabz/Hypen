//! Importing: DOCX (what Google Docs downloads), HTML, Markdown and plain text become chapters.
//! No dependencies: a small inflate (RFC 1951) and ZIP reader live here too.
use crate::doc::*;
use crate::html;

// ---------------------------------------------------------------- inflate

struct Bits<'a> {
    d: &'a [u8],
    pos: usize,
    bit: u32,
    cnt: u32,
}

impl Bits<'_> {
    fn bits(&mut self, n: u32) -> Result<u32, String> {
        while self.cnt < n {
            let b = *self.d.get(self.pos).ok_or("The file is cut short.")? as u32;
            self.pos += 1;
            self.bit |= b << self.cnt;
            self.cnt += 8;
        }
        let v = self.bit & ((1u32 << n) - 1);
        self.bit >>= n;
        self.cnt -= n;
        Ok(v)
    }
}

struct Huff {
    count: [u16; 16],
    symbol: Vec<u16>,
}

fn huff(lengths: &[u8]) -> Huff {
    let mut count = [0u16; 16];
    for &l in lengths {
        count[l as usize] += 1;
    }
    count[0] = 0;
    let mut offs = [0u16; 16];
    for i in 1..15 {
        offs[i + 1] = offs[i] + count[i];
    }
    let mut symbol = vec![0u16; lengths.len()];
    for (s, &l) in lengths.iter().enumerate() {
        if l != 0 {
            symbol[offs[l as usize] as usize] = s as u16;
            offs[l as usize] += 1;
        }
    }
    Huff { count, symbol }
}

fn decode(b: &mut Bits, h: &Huff) -> Result<u16, String> {
    let (mut code, mut first, mut index) = (0i32, 0i32, 0i32);
    for len in 1..16 {
        code |= b.bits(1)? as i32;
        let count = h.count[len] as i32;
        if code - count < first {
            return h.symbol.get((index + (code - first)) as usize).copied().ok_or_else(|| "Damaged compressed data.".to_string());
        }
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
    }
    Err("Damaged compressed data.".into())
}

const LBASE: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const MAX_OUT: usize = 256 << 20;

pub fn inflate(data: &[u8]) -> Result<Vec<u8>, String> {
    let mut b = Bits { d: data, pos: 0, bit: 0, cnt: 0 };
    let mut out: Vec<u8> = Vec::new();
    loop {
        let last = b.bits(1)?;
        match b.bits(2)? {
            0 => {
                b.bit = 0;
                b.cnt = 0;
                let p = b.pos;
                let head = data.get(p..p + 4).ok_or("The file is cut short.")?;
                let len = u16::from_le_bytes([head[0], head[1]]) as usize;
                out.extend_from_slice(data.get(p + 4..p + 4 + len).ok_or("The file is cut short.")?);
                b.pos = p + 4 + len;
            }
            t @ (1 | 2) => {
                let (lit, dist) = if t == 1 {
                    let mut l = [8u8; 288];
                    l[144..256].fill(9);
                    l[256..280].fill(7);
                    (huff(&l), huff(&[5u8; 30]))
                } else {
                    let nlen = b.bits(5)? as usize + 257;
                    let ndist = b.bits(5)? as usize + 1;
                    let ncode = b.bits(4)? as usize + 4;
                    if nlen > 286 || ndist > 30 {
                        return Err("Damaged compressed data.".into());
                    }
                    const ORDER: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
                    let mut cl = [0u8; 19];
                    for &o in ORDER.iter().take(ncode) {
                        cl[o] = b.bits(3)? as u8;
                    }
                    let clh = huff(&cl);
                    let mut lengths = vec![0u8; nlen + ndist];
                    let mut i = 0;
                    while i < nlen + ndist {
                        let sym = decode(&mut b, &clh)?;
                        if sym < 16 {
                            lengths[i] = sym as u8;
                            i += 1;
                        } else {
                            let (val, rep) = match sym {
                                16 => (*lengths.get(i.wrapping_sub(1)).ok_or("Damaged compressed data.")?, 3 + b.bits(2)? as usize),
                                17 => (0, 3 + b.bits(3)? as usize),
                                _ => (0, 11 + b.bits(7)? as usize),
                            };
                            if i + rep > nlen + ndist {
                                return Err("Damaged compressed data.".into());
                            }
                            lengths[i..i + rep].fill(val);
                            i += rep;
                        }
                    }
                    (huff(&lengths[..nlen]), huff(&lengths[nlen..]))
                };
                loop {
                    let sym = decode(&mut b, &lit)? as usize;
                    if sym < 256 {
                        out.push(sym as u8);
                    } else if sym == 256 {
                        break;
                    } else {
                        let s = sym - 257;
                        if s >= 29 {
                            return Err("Damaged compressed data.".into());
                        }
                        let len = LBASE[s] as usize + b.bits(LEXT[s] as u32)? as usize;
                        let ds = decode(&mut b, &dist)? as usize;
                        if ds >= 30 {
                            return Err("Damaged compressed data.".into());
                        }
                        let d = DBASE[ds] as usize + b.bits(DEXT[ds] as u32)? as usize;
                        if d > out.len() {
                            return Err("Damaged compressed data.".into());
                        }
                        let start = out.len() - d;
                        for k in 0..len {
                            out.push(out[start + k]);
                        }
                    }
                    if out.len() > MAX_OUT {
                        return Err("That file is too large to open.".into());
                    }
                }
            }
            _ => return Err("Damaged compressed data.".into()),
        }
        if last == 1 {
            return Ok(out);
        }
    }
}

// ---------------------------------------------------------------- zip reader

pub struct ZipReader<'a> {
    d: &'a [u8],
    entries: Vec<(String, u16, usize, usize)>, // name, method, local offset, compressed size
}

fn u16_at(d: &[u8], i: usize) -> Option<usize> {
    Some(u16::from_le_bytes([*d.get(i)?, *d.get(i + 1)?]) as usize)
}
fn u32_at(d: &[u8], i: usize) -> Option<usize> {
    Some(u32::from_le_bytes([*d.get(i)?, *d.get(i + 1)?, *d.get(i + 2)?, *d.get(i + 3)?]) as usize)
}

impl<'a> ZipReader<'a> {
    pub fn new(d: &'a [u8]) -> Result<Self, String> {
        let bad = || "That is not a Word (.docx) file.".to_string();
        if d.len() < 22 || &d[..2] != b"PK" {
            return Err(bad());
        }
        let from = d.len().saturating_sub(22 + 65535);
        let eocd = (from..=d.len() - 22).rev().find(|&i| d[i..i + 4] == [0x50, 0x4b, 0x05, 0x06]).ok_or_else(bad)?;
        let count = u16_at(d, eocd + 10).ok_or_else(bad)?;
        let mut p = u32_at(d, eocd + 16).ok_or_else(bad)?;
        let mut entries = Vec::new();
        for _ in 0..count {
            if u32_at(d, p).ok_or_else(bad)? != 0x0201_4b50 {
                return Err(bad());
            }
            let method = u16_at(d, p + 10).ok_or_else(bad)? as u16;
            let csize = u32_at(d, p + 20).ok_or_else(bad)?;
            let (nl, el, cl) = (u16_at(d, p + 28).ok_or_else(bad)?, u16_at(d, p + 30).ok_or_else(bad)?, u16_at(d, p + 32).ok_or_else(bad)?);
            let off = u32_at(d, p + 42).ok_or_else(bad)?;
            let name = String::from_utf8_lossy(d.get(p + 46..p + 46 + nl).ok_or_else(bad)?).to_string();
            entries.push((name, method, off, csize));
            p += 46 + nl + el + cl;
        }
        Ok(ZipReader { d, entries })
    }

    pub fn read(&self, name: &str) -> Option<Vec<u8>> {
        let (_, method, off, csize) = self.entries.iter().find(|e| e.0 == name)?;
        if u32_at(self.d, *off)? != 0x0403_4b50 {
            return None;
        }
        let start = off + 30 + u16_at(self.d, off + 26)? + u16_at(self.d, off + 28)?;
        let raw = self.d.get(start..start + csize)?;
        match method {
            0 => Some(raw.to_vec()),
            8 => inflate(raw).ok(),
            _ => None,
        }
    }
}

// ---------------------------------------------------------------- tiny XML helpers

fn unescape(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        match rest.find(';').filter(|&e| e <= 10) {
            Some(e) => {
                let ent = &rest[1..e];
                match ent {
                    "amp" => out.push('&'),
                    "lt" => out.push('<'),
                    "gt" => out.push('>'),
                    "quot" => out.push('"'),
                    "apos" => out.push('\''),
                    _ => {
                        let n = ent.strip_prefix("#x").and_then(|h| u32::from_str_radix(h, 16).ok()).or_else(|| ent.strip_prefix('#').and_then(|d| d.parse().ok()));
                        match n.and_then(char::from_u32) {
                            Some(c) => out.push(c),
                            None => out.push_str(&rest[..=e]),
                        }
                    }
                }
                rest = &rest[e + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Value of `name="..."` inside a tag's text.
fn attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let key = format!("{name}=\"");
    let i = tag.find(&key)? + key.len();
    let j = tag[i..].find('"')?;
    Some(&tag[i..i + j])
}

/// Split XML into ("tag text without <>", is_text) tokens.
enum Tok<'a> {
    Open(&'a str, bool), // tag body, self-closing
    Close(&'a str),
    Text(&'a str),
}

fn tokens(xml: &str) -> Vec<Tok<'_>> {
    let mut out = Vec::new();
    let mut i = 0;
    let b = xml.as_bytes();
    while i < b.len() {
        if b[i] == b'<' {
            let Some(e) = xml[i..].find('>') else { break };
            let body = &xml[i + 1..i + e];
            if body.starts_with('?') || body.starts_with('!') {
            } else if let Some(c) = body.strip_prefix('/') {
                out.push(Tok::Close(c.trim()));
            } else if let Some(o) = body.strip_suffix('/') {
                out.push(Tok::Open(o, true));
            } else {
                out.push(Tok::Open(body, false));
            }
            i += e + 1;
        } else {
            let e = xml[i..].find('<').map(|n| i + n).unwrap_or(b.len());
            out.push(Tok::Text(&xml[i..e]));
            i = e;
        }
    }
    out
}

fn name_of(tag: &str) -> &str {
    tag.split(|c: char| c.is_whitespace()).next().unwrap_or("")
}

// ---------------------------------------------------------------- docx

#[derive(Default)]
struct DocxMaps {
    /// style id → heading level (0 = Title)
    heading: Vec<(String, u8)>,
    quote: Vec<String>,
    /// style id → numId (list styles such as "List Bullet")
    style_num: Vec<(String, String)>,
    /// style id → bullet? for styles recognised by name
    list_style: Vec<(String, bool)>,
    /// numId → true when bullet
    bullet: Vec<(String, bool)>,
}

fn parse_styles(xml: &str) -> DocxMaps {
    let mut m = DocxMaps::default();
    let mut cur: Option<String> = None;
    for t in tokens(xml) {
        match t {
            Tok::Open(tag, _) if name_of(tag) == "w:style" => cur = attr(tag, "w:styleId").map(str::to_string),
            Tok::Open(tag, _) if name_of(tag) == "w:name" => {
                if let (Some(id), Some(n)) = (&cur, attr(tag, "w:val")) {
                    let n = n.to_lowercase();
                    if n == "title" {
                        m.heading.push((id.clone(), 0));
                    } else if let Some(d) = n.strip_prefix("heading ").and_then(|d| d.trim().parse::<u8>().ok()) {
                        m.heading.push((id.clone(), d.clamp(1, 6)));
                    } else if n.starts_with("list bullet") {
                        m.list_style.push((id.clone(), true));
                    } else if n.starts_with("list number") {
                        m.list_style.push((id.clone(), false));
                    } else if n == "quote" || n == "intense quote" || n == "block text" {
                        m.quote.push(id.clone());
                    }
                }
            }
            Tok::Open(tag, _) if name_of(tag) == "w:numId" && cur.is_some() => {
                if let (Some(id), Some(v)) = (&cur, attr(tag, "w:val")) {
                    m.style_num.push((id.clone(), v.to_string()));
                }
            }
            Tok::Close(tag) if tag == "w:style" => cur = None,
            _ => {}
        }
    }
    m
}

fn parse_numbering(xml: &str, m: &mut DocxMaps) {
    // abstractNumId → numFmt of its first level
    let mut abs: Vec<(String, bool)> = Vec::new();
    let (mut cur_abs, mut cur_num): (Option<String>, Option<String>) = (None, None);
    let mut first_fmt_seen = false;
    for t in tokens(xml) {
        match t {
            Tok::Open(tag, _) => match name_of(tag) {
                "w:abstractNum" => {
                    cur_abs = attr(tag, "w:abstractNumId").map(str::to_string);
                    first_fmt_seen = false;
                }
                "w:numFmt" if cur_abs.is_some() && !first_fmt_seen => {
                    first_fmt_seen = true;
                    abs.push((cur_abs.clone().unwrap(), attr(tag, "w:val") == Some("bullet")));
                }
                "w:num" => cur_num = attr(tag, "w:numId").map(str::to_string),
                "w:abstractNumId" if cur_num.is_some() => {
                    if let Some(a) = attr(tag, "w:val") {
                        let bullet = abs.iter().find(|x| x.0 == a).map(|x| x.1).unwrap_or(true);
                        m.bullet.push((cur_num.clone().unwrap(), bullet));
                    }
                }
                _ => {}
            },
            Tok::Close(tag) if tag == "w:abstractNum" => cur_abs = None,
            Tok::Close(tag) if tag == "w:num" => cur_num = None,
            _ => {}
        }
    }
}

fn push_run(runs: &mut Vec<Run>, text: &str, st: &Style) {
    if text.is_empty() {
        return;
    }
    if let Some(last) = runs.last_mut() {
        if last.style == *st && last.text != "\n" && text != "\n" {
            last.text.push_str(text);
            return;
        }
    }
    runs.push(Run { text: text.to_string(), style: st.clone() });
}

pub struct Imported {
    pub title: String,
    pub blocks: Vec<Block>,
    pub skipped_images: usize,
}

pub fn parse_docx(bytes: &[u8]) -> Result<Imported, String> {
    let zip = ZipReader::new(bytes)?;
    let doc = zip.read("word/document.xml").ok_or("That is not a Word (.docx) file.")?;
    let doc = String::from_utf8_lossy(&doc).to_string();
    let mut maps = zip.read("word/styles.xml").map(|s| parse_styles(&String::from_utf8_lossy(&s))).unwrap_or_default();
    if let Some(n) = zip.read("word/numbering.xml") {
        parse_numbering(&String::from_utf8_lossy(&n), &mut maps);
    }

    let mut blocks: Vec<Block> = Vec::new();
    let mut title = String::new();
    let mut skipped = 0usize;

    // paragraph state
    let mut in_p = false;
    let mut runs: Vec<Run> = Vec::new();
    let mut p_style = String::new();
    let mut p_align = Align::Left;
    let mut p_num: Option<String> = None;
    let mut p_lvl = 0u8;
    let mut page_break = false;
    // run state
    let mut st = Style::default();
    let mut in_t = false;
    // table state
    let mut table: Option<Vec<Vec<Vec<Run>>>> = None;
    let mut row: Vec<Vec<Run>> = Vec::new();
    let mut cell: Vec<Run> = Vec::new();
    let mut in_rpr = false;
    let mut in_ppr = false;

    let on = |tag: &str| attr(tag, "w:val").map(|v| !matches!(v, "0" | "false" | "none" | "off")).unwrap_or(true);

    for t in tokens(&doc) {
        match t {
            Tok::Open(tag, selfc) => {
                match name_of(tag) {
                    "w:p" => {
                        in_p = !selfc;
                        runs = Vec::new();
                        p_style.clear();
                        p_align = Align::Left;
                        p_num = None;
                        p_lvl = 0;
                        page_break = false;
                        if selfc {
                            // an empty paragraph: nothing to keep
                        }
                    }
                    "w:pPr" => in_ppr = !selfc,
                    "w:rPr" => in_rpr = !selfc,
                    "w:r" => st = Style::default(),
                    "w:pStyle" if in_ppr => p_style = attr(tag, "w:val").unwrap_or("").to_string(),
                    "w:jc" if in_ppr => {
                        p_align = match attr(tag, "w:val") {
                            Some("center") => Align::Center,
                            Some("right") | Some("end") => Align::Right,
                            Some("both") | Some("distribute") => Align::Justify,
                            _ => Align::Left,
                        }
                    }
                    "w:numId" if in_ppr => {
                        let v = attr(tag, "w:val").unwrap_or("0");
                        if v != "0" {
                            p_num = Some(v.to_string());
                        }
                    }
                    "w:ilvl" if in_ppr => p_lvl = attr(tag, "w:val").and_then(|v| v.parse().ok()).unwrap_or(0),
                    "w:b" if in_rpr => st.bold = on(tag),
                    "w:i" if in_rpr => st.italic = on(tag),
                    "w:u" if in_rpr => st.underline = on(tag),
                    "w:strike" | "w:dstrike" if in_rpr => st.strike = on(tag),
                    "w:vertAlign" if in_rpr => {
                        st.sup = attr(tag, "w:val") == Some("superscript");
                        st.sub = attr(tag, "w:val") == Some("subscript");
                    }
                    "w:t" => in_t = !selfc,
                    "w:tab" if in_p && !in_ppr => push_run(&mut runs, "\t", &st),
                    "w:br" if in_p => {
                        if attr(tag, "w:type") == Some("page") {
                            page_break = true;
                        } else {
                            push_run(&mut runs, "\n", &st);
                        }
                    }
                    "w:drawing" | "w:pict" => skipped += 1,
                    "w:tbl" => table = Some(Vec::new()),
                    "w:tr" => row = Vec::new(),
                    "w:tc" => cell = Vec::new(),
                    _ => {}
                }
            }
            Tok::Text(s) if in_t => push_run(&mut runs, &unescape(s), &st),
            Tok::Text(_) => {}
            Tok::Close(tag) => match tag {
                "w:t" => in_t = false,
                "w:rPr" => in_rpr = false,
                "w:pPr" => in_ppr = false,
                "w:p" => {
                    in_p = false;
                    let text: String = runs.iter().map(|r| r.text.as_str()).collect();
                    let plain = text.trim();
                    if table.is_some() {
                        if !cell.is_empty() && !plain.is_empty() {
                            push_run(&mut cell, "\n", &Style::default());
                        }
                        cell.append(&mut runs);
                        continue;
                    }
                    let head = maps.heading.iter().find(|h| h.0 == p_style).map(|h| h.1);
                    if page_break && plain.is_empty() {
                        blocks.push(Block::PageBreak);
                        continue;
                    }
                    if plain.is_empty() {
                        continue;
                    }
                    // trim stray whitespace at the ends of the block
                    if let Some(f) = runs.first_mut() {
                        f.text = f.text.trim_start().to_string();
                    }
                    if let Some(l) = runs.last_mut() {
                        l.text = l.text.trim_end().to_string();
                    }
                    let runs_now = std::mem::take(&mut runs);
                    match head {
                        Some(0) => {
                            if title.is_empty() {
                                title = plain.to_string();
                            }
                        }
                        Some(n) => blocks.push(Block::Text { kind: Kind::Heading(n), align: Align::Left, runs: runs_now.into_iter().map(|mut r| { r.style.bold = false; r }).collect() }),
                        None => {
                            let num = p_num.clone().or_else(|| maps.style_num.iter().find(|x| x.0 == p_style).map(|x| x.1.clone()));
                            let by_name = maps.list_style.iter().find(|x| x.0 == p_style).map(|x| x.1);
                            let kind = if let Some(n) = &num {
                                let bullet = maps.bullet.iter().find(|b| &b.0 == n).map(|b| b.1).or(by_name).unwrap_or(true);
                                if bullet { Kind::Bullet(p_lvl.min(5)) } else { Kind::Numbered(p_lvl.min(5)) }
                            } else if let Some(b) = by_name {
                                if b { Kind::Bullet(p_lvl.min(5)) } else { Kind::Numbered(p_lvl.min(5)) }
                            } else if maps.quote.contains(&p_style) {
                                Kind::Quote
                            } else {
                                Kind::Paragraph
                            };
                            blocks.push(Block::Text { kind, align: p_align, runs: runs_now });
                        }
                    }
                    if page_break {
                        blocks.push(Block::PageBreak);
                    }
                }
                "w:tc" => row.push(std::mem::take(&mut cell)),
                "w:tr" => {
                    if let Some(t) = table.as_mut() {
                        t.push(std::mem::take(&mut row));
                    }
                }
                "w:tbl" => {
                    if let Some(t) = table.take() {
                        if !t.is_empty() {
                            blocks.push(Block::Table(t));
                        }
                    }
                }
                _ => {}
            },
        }
    }
    Ok(Imported { title, blocks, skipped_images: skipped })
}

// ---------------------------------------------------------------- splitting into chapters

pub struct Part {
    pub title: String,
    pub blocks: Vec<Block>,
}

fn chapter_line(s: &str) -> bool {
    let t = s.trim();
    if t.is_empty() || t.chars().count() > 60 {
        return false;
    }
    let l = t.to_lowercase();
    ["chapter ", "prologue", "epilogue", "interlude", "part ", "book ", "act ", "afterword", "foreword", "preface", "intro"].iter().any(|k| l.starts_with(k))
        && !t.ends_with(',')
}

/// Cut a flat list of blocks into chapters.
/// `split`: "auto", "h1", "h2", "lines" (lines that start with "Chapter…") or "none".
pub fn split_chapters(blocks: Vec<Block>, split: &str, fallback_title: &str) -> Vec<Part> {
    let level_of = |b: &Block| match b {
        Block::Text { kind: Kind::Heading(n), .. } if !b.plain().trim().is_empty() => Some(*n),
        _ => None,
    };
    let mut counts = [0usize; 7];
    for b in &blocks {
        if let Some(n) = level_of(b) {
            counts[n as usize] += 1;
        }
    }
    // Which blocks start a chapter?
    let is_start: Box<dyn Fn(&Block) -> bool> = match split {
        "none" => Box::new(|_| false),
        "lines" => Box::new(|b| matches!(b, Block::Text { .. }) && chapter_line(&b.plain())),
        "h1" | "h2" => {
            let want: u8 = if split == "h1" { 1 } else { 2 };
            Box::new(move |b| level_of(b) == Some(want))
        }
        _ => {
            // auto: the highest heading level that appears at least twice, else the highest level present, else "Chapter" lines
            let lvl = (1..=6).find(|&n| counts[n] >= 2).or_else(|| (1..=6).find(|&n| counts[n] >= 1));
            match lvl {
                Some(n) => Box::new(move |b| level_of(b) == Some(n as u8)),
                None => {
                    let lines = blocks.iter().filter(|b| matches!(b, Block::Text { .. }) && chapter_line(&b.plain())).count();
                    if lines >= 2 { Box::new(|b| matches!(b, Block::Text { .. }) && chapter_line(&b.plain())) } else { Box::new(|_| false) }
                }
            }
        }
    };
    let mut parts: Vec<Part> = Vec::new();
    let mut lead: Vec<Block> = Vec::new();
    for b in blocks {
        if is_start(&b) {
            parts.push(Part { title: b.plain().trim().to_string(), blocks: Vec::new() });
        } else if let Some(p) = parts.last_mut() {
            p.blocks.push(b);
        } else {
            lead.push(b);
        }
    }
    let words = |bs: &[Block]| bs.iter().map(|b| word_count(&b.plain())).sum::<usize>();
    if parts.is_empty() {
        return vec![Part { title: fallback_title.to_string(), blocks: lead }];
    }
    // Text before the first heading is a chapter of its own only when it is substantial.
    if words(&lead) >= 40 {
        parts.insert(0, Part { title: "Opening".into(), blocks: lead });
    }
    for p in &mut parts {
        while matches!(p.blocks.last(), Some(Block::PageBreak)) {
            p.blocks.pop();
        }
        while matches!(p.blocks.first(), Some(Block::PageBreak)) {
            p.blocks.remove(0);
        }
        if p.title.is_empty() {
            p.title = "Untitled chapter".into();
        }
    }
    parts
}

// ---------------------------------------------------------------- plain text and markdown

pub fn parse_text(text: &str) -> Vec<Block> {
    let mut blocks = Vec::new();
    let mut para: Vec<String> = Vec::new();
    let run = |s: &str| vec![Run { text: s.to_string(), style: Style::default() }];
    let flush = |para: &mut Vec<String>, blocks: &mut Vec<Block>| {
        if !para.is_empty() {
            // Hard-wrapped text: join the lines of a paragraph; separate paragraphs are blank-line separated.
            blocks.push(Block::Text { kind: Kind::Paragraph, align: Align::Left, runs: run(&para.join(" ")) });
            para.clear();
        }
    };
    // When most lines are separated by blank lines the file is "one paragraph per block"; otherwise every line is a paragraph.
    let lines: Vec<&str> = text.lines().collect();
    let blanks = lines.iter().filter(|l| l.trim().is_empty()).count();
    let wrapped = blanks * 3 >= lines.len().max(1) && blanks > 0;
    for l in lines {
        let t = l.trim();
        if t.is_empty() {
            flush(&mut para, &mut blocks);
        } else if let Some(h) = t.strip_prefix('#') {
            flush(&mut para, &mut blocks);
            let level = 1 + h.chars().take_while(|&c| c == '#').count();
            let title = h.trim_start_matches('#').trim();
            blocks.push(Block::Text { kind: Kind::Heading(level.min(6) as u8), align: Align::Left, runs: run(title) });
        } else if t == "---" || t == "***" || t == "* * *" {
            flush(&mut para, &mut blocks);
            blocks.push(Block::Rule);
        } else if wrapped {
            para.push(t.to_string());
        } else {
            blocks.push(Block::Text { kind: Kind::Paragraph, align: Align::Left, runs: run(t) });
        }
    }
    flush(&mut para, &mut blocks);
    blocks
}

/// Chapters as JSON-ready (title, html, words) tuples.
pub fn parts_to_chapters(parts: Vec<Part>) -> Vec<(String, String, usize)> {
    parts
        .into_iter()
        .map(|p| {
            let words = p.blocks.iter().map(|b| word_count(&b.plain())).sum();
            let h = if p.blocks.is_empty() { "<p><br></p>".to_string() } else { html::to_html(&p.blocks) };
            (p.title, h, words)
        })
        .collect()
}
