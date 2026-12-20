//! HTML <-> document model. Parsing is a whitelist: anything not understood
//! is dropped, so `to_html(parse(x))` is also the app's sanitizer.
use crate::doc::*;
use crate::util::{b64_decode, b64_encode, esc};

fn entity(name: &str) -> Option<char> {
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => '\u{a0}',
        "mdash" => '—',
        "ndash" => '–',
        "hellip" => '…',
        "lsquo" => '‘',
        "rsquo" => '’',
        "ldquo" => '“',
        "rdquo" => '”',
        _ => {
            let n = name.strip_prefix('#')?;
            let v = match n.strip_prefix(['x', 'X']) {
                Some(h) => u32::from_str_radix(h, 16).ok()?,
                None => n.parse().ok()?,
            };
            char::from_u32(v)?
        }
    })
}

pub fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i + 1..];
        match rest.find(';').filter(|&e| e <= 10).and_then(|e| entity(&rest[..e]).map(|c| (c, e))) {
            Some((c, e)) => {
                out.push(c);
                rest = &rest[e + 1..];
            }
            None => out.push('&'),
        }
    }
    out.push_str(rest);
    out
}

struct Tag {
    name: String,
    attrs: Vec<(String, String)>,
    closing: bool,
    self_closing: bool,
}

impl Tag {
    fn attr(&self, k: &str) -> &str {
        self.attrs.iter().find(|a| a.0 == k).map(|a| a.1.as_str()).unwrap_or("")
    }
    fn css(&self, prop: &str) -> Option<String> {
        self.attr("style").split(';').find_map(|d| {
            let (k, v) = d.split_once(':')?;
            (k.trim().eq_ignore_ascii_case(prop)).then(|| v.trim().to_string())
        })
    }
}

/// Parse a tag starting at `s[0] == '<'`; returns the tag and bytes consumed.
fn read_tag(s: &str) -> Option<(Tag, usize)> {
    let b = s.as_bytes();
    let mut i = 1;
    let closing = b.get(i) == Some(&b'/');
    if closing {
        i += 1;
    }
    if !b.get(i)?.is_ascii_alphabetic() {
        return None;
    }
    let start = i;
    while i < b.len() && b[i].is_ascii_alphanumeric() {
        i += 1;
    }
    let mut tag = Tag {
        name: s[start..i].to_ascii_lowercase(),
        attrs: Vec::new(),
        closing,
        self_closing: false,
    };
    loop {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b'/') {
            tag.self_closing = b[i] == b'/';
            i += 1;
        }
        match b.get(i)? {
            b'>' => return Some((tag, i + 1)),
            _ => {
                tag.self_closing = false;
                let k0 = i;
                i += 1;
                while i < b.len() && !b" \t\r\n=>/".contains(&b[i]) {
                    i += 1;
                }
                let key = s.get(k0..i)?.to_ascii_lowercase();
                let mut val = String::new();
                if b.get(i) == Some(&b'=') {
                    i += 1;
                    let q = *b.get(i)?;
                    if q == b'"' || q == b'\'' {
                        let end = s[i + 1..].find(q as char)? + i + 1;
                        val = unescape(&s[i + 1..end]);
                        i = end + 1;
                    } else {
                        let v0 = i;
                        while i < b.len() && !b" \t\r\n>".contains(&b[i]) {
                            i += 1;
                        }
                        val = unescape(&s[v0..i]);
                    }
                }
                tag.attrs.push((key, val));
            }
        }
    }
}

/// Accepts `#rgb`, `#rrggbb` and `rgb()/rgba()`; anything else is ignored.
fn color(v: &str) -> Option<String> {
    let v = v.trim();
    if let Some(h) = v.strip_prefix('#') {
        if !h.chars().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
        return match h.len() {
            3 => Some(h.chars().flat_map(|c| [c, c]).collect::<String>().to_lowercase()),
            6 => Some(h.to_lowercase()),
            _ => None,
        };
    }
    let inner = v.strip_prefix("rgb")?.trim_start_matches('a').trim_start_matches('(').trim_end_matches(')');
    let p: Vec<f32> = inner.split(',').filter_map(|x| x.trim().parse().ok()).collect();
    if p.len() < 3 || p.get(3) == Some(&0.0) {
        return None;
    }
    Some(format!("{:02x}{:02x}{:02x}", p[0] as u8, p[1] as u8, p[2] as u8))
}

fn font_name(v: &str) -> Option<String> {
    let f = v.split(',').next()?.trim().trim_matches(['"', '\'']);
    let ok = !f.is_empty() && f.chars().all(|c| c.is_alphanumeric() || c == ' ' || c == '-');
    ok.then(|| f.to_string())
}

fn styled(base: &Style, t: &Tag) -> Style {
    let mut s = base.clone();
    match t.name.as_str() {
        "b" | "strong" => s.bold = true,
        "i" | "em" => s.italic = true,
        "u" => s.underline = true,
        "s" | "strike" | "del" => s.strike = true,
        "sup" => s.sup = true,
        "sub" => s.sub = true,
        "a" => {
            let h = t.attr("href");
            if ["http://", "https://", "mailto:"].iter().any(|p| h.to_ascii_lowercase().starts_with(p)) {
                s.link = Some(h.to_string());
            }
        }
        "font" => {
            s.color = color(t.attr("color")).or(s.color);
            s.font = font_name(t.attr("face")).or(s.font);
        }
        _ => {}
    }
    if let Some(w) = t.css("font-weight") {
        s.bold = w == "bold" || w.parse::<u32>().map(|n| n >= 600).unwrap_or(false);
    }
    if t.css("font-style").as_deref() == Some("italic") {
        s.italic = true;
    }
    if let Some(d) = t.css("text-decoration").or_else(|| t.css("text-decoration-line")) {
        s.underline |= d.contains("underline");
        s.strike |= d.contains("line-through");
    }
    if let Some(c) = t.css("color").and_then(|c| color(&c)) {
        s.color = Some(c);
    }
    if let Some(c) = t.css("background-color").and_then(|c| color(&c)) {
        s.highlight = Some(c);
    }
    if let Some(f) = t.css("font-family").and_then(|f| font_name(&f)) {
        s.font = Some(f);
    }
    if let Some(v) = t.css("font-size") {
        let pt = v
            .strip_suffix("pt")
            .and_then(|n| n.parse::<f32>().ok())
            .or_else(|| v.strip_suffix("px").and_then(|n| n.parse::<f32>().ok()).map(|n| n * 0.75));
        if let Some(n) = pt {
            s.size = Some((n.round() as u32).clamp(6, 96));
        }
    }
    s
}

fn align_of(t: &Tag, inherited: Align) -> Align {
    let v = t.css("text-align").unwrap_or_else(|| t.attr("align").to_string());
    match v.as_str() {
        "center" => Align::Center,
        "right" | "end" => Align::Right,
        "justify" => Align::Justify,
        "left" | "start" => Align::Left,
        _ => inherited,
    }
}

#[derive(Default)]
struct Builder {
    blocks: Vec<Block>,
    runs: Vec<Run>,
    open: Option<(Kind, Align)>,
    table: Option<Vec<Vec<Vec<Run>>>>,
    in_cell: bool,
}

impl Builder {
    fn push_run(&mut self, text: &str, style: &Style) {
        if let Some(last) = self.runs.last_mut() {
            if &last.style == style {
                last.text.push_str(text);
                return;
            }
        }
        self.runs.push(Run { text: text.to_string(), style: style.clone() });
    }
    /// Close the current text block. `keep_empty` preserves intentional blank lines.
    fn flush(&mut self, keep_empty: bool) {
        if self.in_cell {
            return;
        }
        let mut runs = std::mem::take(&mut self.runs);
        let open = self.open.take();
        // A single trailing <br> only holds the line open in contenteditable.
        if let Some(r) = runs.last_mut() {
            if r.text.ends_with('\n') {
                r.text.pop();
            }
        }
        runs.retain(|r| !r.text.is_empty());
        if runs.is_empty() && !keep_empty {
            return;
        }
        let (kind, align) = open.unwrap_or((Kind::Paragraph, Align::Left));
        self.blocks.push(Block::Text { kind, align, runs });
    }
}

struct Open {
    name: String,
    style: Style,
    align: Align,
}

pub fn parse(html: &str) -> Vec<Block> {
    let mut b = Builder::default();
    let mut stack: Vec<Open> = Vec::new();
    let mut lists: Vec<bool> = Vec::new(); // true = numbered
    let mut i = 0;
    let bytes = html.as_bytes();
    while i < html.len() {
        if bytes[i] == b'<' {
            if html[i..].starts_with("<!--") {
                i = html[i..].find("-->").map(|e| i + e + 3).unwrap_or(html.len());
                continue;
            }
            if let Some((tag, used)) = read_tag(&html[i..]) {
                i += used;
                let name = tag.name.as_str();
                if !tag.closing && matches!(name, "script" | "style" | "title" | "template" | "noscript") {
                    let end = format!("</{name}");
                    let lower = html[i..].to_ascii_lowercase();
                    i = lower.find(&end).map(|e| i + e).unwrap_or(html.len());
                    continue;
                }
                handle(&tag, &mut b, &mut stack, &mut lists);
                continue;
            }
            if html[i..].starts_with("<!") || html[i..].starts_with("<?") {
                i = html[i..].find('>').map(|e| i + e + 1).unwrap_or(html.len());
                continue;
            }
        }
        let step = html[i..].chars().next().map_or(1, char::len_utf8);
        let next = html[i + step..].find('<').map(|n| i + step + n).unwrap_or(html.len());
        let raw = &html[i..next];
        i = next;
        // Collapse source whitespace like a browser does (nbsp survives).
        let mut text = String::with_capacity(raw.len());
        for c in raw.chars() {
            if matches!(c, ' ' | '\n' | '\r' | '\t') {
                if !text.ends_with(' ') {
                    text.push(' ');
                }
            } else {
                text.push(c);
            }
        }
        if text == " " && b.runs.is_empty() {
            continue;
        }
        let text = unescape(&text).replace('\u{200b}', "");
        let style = stack.last().map(|o| o.style.clone()).unwrap_or_default();
        if b.open.is_none() {
            let align = stack.last().map(|o| o.align).unwrap_or_default();
            b.open = Some((Kind::Paragraph, align));
        }
        b.push_run(&text, &style);
    }
    b.in_cell = false;
    b.flush(false);
    if let Some(t) = b.table.take() {
        b.blocks.push(Block::Table(t));
    }
    b.blocks
}

fn handle(tag: &Tag, b: &mut Builder, stack: &mut Vec<Open>, lists: &mut Vec<bool>) {
    let name = tag.name.as_str();
    let inherited = stack.last().map(|o| o.align).unwrap_or_default();
    let block_tag = matches!(
        name,
        "p" | "div" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "li" | "blockquote" | "pre"
    );
    if tag.closing {
        match name {
            "ul" | "ol" => {
                b.flush(false);
                lists.pop();
            }
            "td" | "th" => {
                b.in_cell = false;
                let runs = std::mem::take(&mut b.runs);
                b.open = None;
                if let Some(row) = b.table.as_mut().and_then(|t| t.last_mut()) {
                    row.push(runs);
                }
            }
            "table" => {
                if let Some(mut t) = b.table.take() {
                    t.retain(|r| !r.is_empty());
                    if !t.is_empty() {
                        b.blocks.push(Block::Table(t));
                    }
                }
            }
            _ if block_tag => b.flush(false),
            _ => {}
        }
        if let Some(pos) = stack.iter().rposition(|o| o.name == name) {
            stack.truncate(pos);
        }
        return;
    }
    match name {
        "br" => {
            let style = stack.last().map(|o| o.style.clone()).unwrap_or_default();
            if b.open.is_none() {
                b.open = Some((Kind::Paragraph, inherited));
            }
            // <p><br></p> is a deliberate blank line.
            if b.runs.is_empty() && !b.in_cell && stack.last().is_some_and(|o| o.name == "p" || o.name == "div") {
                b.flush(true);
            } else {
                b.push_run("\n", &style);
            }
            return;
        }
        "hr" => {
            b.flush(false);
            b.blocks.push(if tag.attr("class").contains("page-break") { Block::PageBreak } else { Block::Rule });
            return;
        }
        "img" => {
            if let Some(data) = tag.attr("src").strip_prefix("data:image/jpeg;base64,") {
                let jpeg = b64_decode(data);
                if let Some((w, h, _)) = jpeg_size(&jpeg) {
                    let shown: u32 = tag.attr("width").parse().unwrap_or(w).clamp(1, 4000);
                    let height = (h as u64 * shown as u64 / w.max(1) as u64).max(1) as u32;
                    b.flush(false);
                    b.blocks.push(Block::Image { jpeg, width: shown, height });
                }
            }
            return;
        }
        "meta" | "link" | "input" | "col" | "wbr" | "source" => return,
        "ul" | "ol" => {
            b.flush(false);
            lists.push(name == "ol");
        }
        "table" => {
            b.flush(false);
            b.table.get_or_insert_with(Vec::new);
        }
        "tr" => {
            if let Some(t) = b.table.as_mut() {
                t.push(Vec::new());
            }
        }
        "td" | "th" => {
            if b.table.is_some() {
                b.runs.clear();
                b.in_cell = true;
            }
        }
        _ => {}
    }
    let align = if block_tag { align_of(tag, inherited) } else { inherited };
    if block_tag && !b.in_cell {
        // <li><p>..</p></li> keeps the list kind.
        let in_item = matches!(b.open, Some((Kind::Bullet(_) | Kind::Numbered(_) | Kind::Quote, _))) && b.runs.is_empty();
        if !(in_item && matches!(name, "p" | "div")) {
            b.flush(false);
            let depth = lists.len().saturating_sub(1).min(5) as u8;
            let kind = match name {
                "li" if lists.last() == Some(&true) => Kind::Numbered(depth),
                "li" => Kind::Bullet(depth),
                "blockquote" => Kind::Quote,
                n if n.len() == 2 && n.starts_with('h') => Kind::Heading(n[1..].parse().unwrap_or(1)),
                _ if stack.iter().any(|o| o.name == "blockquote") => Kind::Quote,
                _ => Kind::Paragraph,
            };
            b.open = Some((kind, align));
        }
    } else if block_tag && !b.runs.is_empty() {
        let style = Style::default();
        b.push_run("\n", &style);
    }
    if !tag.self_closing {
        let base = stack.last().map(|o| o.style.clone()).unwrap_or_default();
        stack.push(Open { name: tag.name.clone(), style: styled(&base, tag), align });
    }
}

pub fn runs_html(runs: &[Run]) -> String {
    let mut out = String::new();
    for r in runs {
        let s = &r.style;
        let mut open = String::new();
        let mut close: Vec<&str> = Vec::new();
        let mut tag = |o: String, c: &'static str| {
            open.push_str(&o);
            close.push(c);
        };
        if let Some(l) = &s.link {
            tag(format!("<a href=\"{}\">", esc(l)), "</a>");
        }
        let mut css = String::new();
        if let Some(c) = &s.color {
            css.push_str(&format!("color:#{c};"));
        }
        if let Some(c) = &s.highlight {
            css.push_str(&format!("background-color:#{c};"));
        }
        if let Some(n) = s.size {
            css.push_str(&format!("font-size:{n}pt;"));
        }
        if let Some(f) = &s.font {
            css.push_str(&format!("font-family:{f};"));
        }
        if !css.is_empty() {
            tag(format!("<span style=\"{}\">", esc(&css)), "</span>");
        }
        for (on, o, c) in [
            (s.bold, "<b>", "</b>"),
            (s.italic, "<i>", "</i>"),
            (s.underline, "<u>", "</u>"),
            (s.strike, "<s>", "</s>"),
            (s.sup, "<sup>", "</sup>"),
            (s.sub, "<sub>", "</sub>"),
        ] {
            if on {
                tag(o.to_string(), c);
            }
        }
        out.push_str(&open);
        // Keep runs of spaces visible after a round trip.
        out.push_str(&esc(&r.text).replace("  ", " \u{a0}").replace('\n', "<br>"));
        for c in close.iter().rev() {
            out.push_str(c);
        }
    }
    out
}

pub fn to_html(blocks: &[Block]) -> String {
    let mut out = String::new();
    let mut lists: Vec<&str> = Vec::new();
    for block in blocks {
        let item = match block {
            Block::Text { kind: Kind::Bullet(d), .. } => Some(("ul", *d as usize + 1)),
            Block::Text { kind: Kind::Numbered(d), .. } => Some(("ol", *d as usize + 1)),
            _ => None,
        };
        let (want, depth) = item.unwrap_or(("", 0));
        while lists.len() > depth || (lists.len() == depth && depth > 0 && lists[depth - 1] != want) {
            out.push_str(&format!("</{}>", lists.pop().unwrap_or("ul")));
        }
        while lists.len() < depth {
            out.push_str(&format!("<{want}>"));
            lists.push(want);
        }
        match block {
            Block::Text { kind, align, runs } => {
                let t = match kind {
                    Kind::Paragraph => "p".to_string(),
                    Kind::Heading(n) => format!("h{}", n.clamp(&1, &6)),
                    Kind::Quote => "blockquote".to_string(),
                    _ => "li".to_string(),
                };
                let a = match align {
                    Align::Left => "",
                    Align::Center => " style=\"text-align:center\"",
                    Align::Right => " style=\"text-align:right\"",
                    Align::Justify => " style=\"text-align:justify\"",
                };
                let inner = if runs.is_empty() { "<br>".into() } else { runs_html(runs) };
                out.push_str(&format!("<{t}{a}>{inner}</{t}>"));
            }
            Block::Table(rows) => {
                out.push_str("<table><tbody>");
                for row in rows {
                    out.push_str("<tr>");
                    for cell in row {
                        let inner = if cell.is_empty() { "<br>".into() } else { runs_html(cell) };
                        out.push_str(&format!("<td>{inner}</td>"));
                    }
                    out.push_str("</tr>");
                }
                out.push_str("</tbody></table>");
            }
            Block::Image { jpeg, width, .. } => out.push_str(&format!(
                "<p><img width=\"{width}\" src=\"data:image/jpeg;base64,{}\"></p>",
                b64_encode(jpeg)
            )),
            Block::PageBreak => out.push_str("<hr class=\"page-break\">"),
            Block::Rule => out.push_str("<hr>"),
        }
    }
    while let Some(l) = lists.pop() {
        out.push_str(&format!("</{l}>"));
    }
    out
}
