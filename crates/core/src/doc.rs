//! The document model every exporter works from.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Style {
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub sup: bool,
    pub sub: bool,
    /// `rrggbb`, no '#'
    pub color: Option<String>,
    pub highlight: Option<String>,
    /// points
    pub size: Option<u32>,
    pub font: Option<String>,
    pub link: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Run {
    /// '\n' means a line break inside the block.
    pub text: String,
    pub style: Style,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Align {
    #[default]
    Left,
    Center,
    Right,
    Justify,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Paragraph,
    Heading(u8),
    Quote,
    Bullet(u8),
    Numbered(u8),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Block {
    Text { kind: Kind, align: Align, runs: Vec<Run> },
    Table(Vec<Vec<Vec<Run>>>),
    /// Always a JPEG (the editor converts on insert).
    Image { jpeg: Vec<u8>, width: u32, height: u32 },
    PageBreak,
    Rule,
}

impl Block {
    pub fn plain(&self) -> String {
        let join = |r: &[Run]| r.iter().map(|r| r.text.as_str()).collect::<String>();
        match self {
            Block::Text { runs, .. } => join(runs),
            Block::Table(rows) => rows
                .iter()
                .map(|r| r.iter().map(|c| join(c)).collect::<Vec<_>>().join("\t"))
                .collect::<Vec<_>>()
                .join("\n"),
            Block::Rule => "* * *".into(),
            _ => String::new(),
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Chapter {
    pub title: String,
    pub blocks: Vec<Block>,
}

#[derive(Clone, Debug, Default)]
pub struct Book {
    pub title: String,
    pub author: String,
    pub chapters: Vec<Chapter>,
    /// Cover as (JPEG bytes, width, height).
    pub cover: Option<(Vec<u8>, u32, u32)>,
    pub synopsis: String,
    pub genres: Vec<String>,
    /// Body font family for formats that record one (DOCX).
    pub font: String,
}

pub fn plain_text(blocks: &[Block]) -> String {
    blocks.iter().map(Block::plain).collect::<Vec<_>>().join("\n")
}

pub fn word_count(text: &str) -> usize {
    text.split(|c: char| c.is_whitespace() || c == '—')
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .count()
}

/// (width, height) from a JPEG's start-of-frame marker.
pub fn jpeg_size(d: &[u8]) -> Option<(u32, u32, u8)> {
    if d.get(..2)? != [0xFF, 0xD8] {
        return None;
    }
    let mut i = 2;
    loop {
        while *d.get(i)? == 0xFF && *d.get(i + 1)? == 0xFF {
            i += 1;
        }
        if *d.get(i)? != 0xFF {
            return None;
        }
        let m = *d.get(i + 1)?;
        if (0xC0..=0xCF).contains(&m) && ![0xC4, 0xC8, 0xCC].contains(&m) {
            let h = u16::from_be_bytes([*d.get(i + 5)?, *d.get(i + 6)?]) as u32;
            let w = u16::from_be_bytes([*d.get(i + 7)?, *d.get(i + 8)?]) as u32;
            return Some((w, h, *d.get(i + 9)?));
        }
        i += 2 + u16::from_be_bytes([*d.get(i + 2)?, *d.get(i + 3)?]) as usize;
    }
}
