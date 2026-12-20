use super::zip::Zip;
use crate::doc::*;
use crate::util::esc;

const NS: &str = "xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\" xmlns:style=\"urn:oasis:names:tc:opendocument:xmlns:style:1.0\" \
xmlns:text=\"urn:oasis:names:tc:opendocument:xmlns:text:1.0\" xmlns:table=\"urn:oasis:names:tc:opendocument:xmlns:table:1.0\" \
xmlns:draw=\"urn:oasis:names:tc:opendocument:xmlns:drawing:1.0\" xmlns:fo=\"urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0\" \
xmlns:svg=\"urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" office:version=\"1.2\"";

#[derive(Default)]
struct Ctx {
    auto: Vec<(String, String)>, // (style definition body, name)
    images: Vec<Vec<u8>>,
}

impl Ctx {
    fn style(&mut self, family: &str, parent: &str, props: String) -> String {
        let key = format!("style:family=\"{family}\"{parent}>{props}");
        if let Some((_, n)) = self.auto.iter().find(|a| a.0 == key) {
            return n.clone();
        }
        let name = format!("A{}", self.auto.len() + 1);
        self.auto.push((key, name.clone()));
        name
    }
}

fn odt_text(s: &str) -> String {
    esc(s).replace('\n', "<text:line-break/>").replace('\t', "<text:tab/>").replace("  ", " <text:s/>")
}

fn runs(rs: &[Run], c: &mut Ctx) -> String {
    let mut o = String::new();
    for r in rs {
        let s = &r.style;
        let mut p = String::new();
        if s.bold {
            p += " fo:font-weight=\"bold\"";
        }
        if s.italic {
            p += " fo:font-style=\"italic\"";
        }
        if s.underline {
            p += " style:text-underline-style=\"solid\"";
        }
        if s.strike {
            p += " style:text-line-through-style=\"solid\"";
        }
        if s.sup {
            p += " style:text-position=\"super 58%\"";
        }
        if s.sub {
            p += " style:text-position=\"sub 58%\"";
        }
        if let Some(v) = &s.color {
            p += &format!(" fo:color=\"#{v}\"");
        }
        if let Some(v) = &s.highlight {
            p += &format!(" fo:background-color=\"#{v}\"");
        }
        if let Some(n) = s.size {
            p += &format!(" fo:font-size=\"{n}pt\"");
        }
        if let Some(f) = &s.font {
            p += &format!(" fo:font-family=\"{f}\"");
        }
        let mut t = odt_text(&r.text);
        if !p.is_empty() {
            let name = c.style("text", "", format!("<style:text-properties{p}/>"));
            t = format!("<text:span text:style-name=\"{name}\">{t}</text:span>");
        }
        if let Some(l) = &s.link {
            t = format!("<text:a xlink:type=\"simple\" xlink:href=\"{}\">{t}</text:a>", esc(l));
        }
        o += &t;
    }
    o
}

fn para(c: &mut Ctx, para_props: &str, text_props: &str, inner: &str) -> String {
    let props = format!("<style:paragraph-properties {para_props}/><style:text-properties {text_props}/>");
    let name = c.style("paragraph", "", props);
    format!("<text:p text:style-name=\"{name}\">{inner}</text:p>")
}

fn block(b: &Block, c: &mut Ctx, number: &mut usize) -> String {
    if !matches!(b, Block::Text { kind: Kind::Numbered(_), .. }) {
        *number = 0;
    }
    match b {
        Block::Text { kind, align, runs: rs } => {
            let al = match align {
                Align::Left => "start",
                Align::Center => "center",
                Align::Right => "end",
                Align::Justify => "justify",
            };
            let base = format!("fo:text-align=\"{al}\" fo:margin-bottom=\"0.25cm\"");
            let inner = runs(rs, c);
            match kind {
                Kind::Paragraph => para(c, &base, "", &inner),
                Kind::Heading(n) => {
                    let size = 22u32.saturating_sub(*n as u32 * 2).max(12);
                    let name = c.style("paragraph", "", format!("<style:paragraph-properties {base}/><style:text-properties fo:font-weight=\"bold\" fo:font-size=\"{size}pt\"/>"));
                    format!("<text:h text:style-name=\"{name}\" text:outline-level=\"{n}\">{inner}</text:h>")
                }
                Kind::Quote => para(c, &format!("{base} fo:margin-left=\"1.2cm\" fo:margin-right=\"1.2cm\""), "fo:font-style=\"italic\"", &inner),
                Kind::Bullet(d) | Kind::Numbered(d) => {
                    let mark = if matches!(kind, Kind::Bullet(_)) {
                        "•".to_string()
                    } else {
                        *number += 1;
                        format!("{number}.")
                    };
                    let indent = format!("{base} fo:margin-left=\"{}cm\" fo:text-indent=\"-0.5cm\"", (*d as f32 + 1.0) * 1.0);
                    para(c, &indent, "", &format!("{mark} {inner}"))
                }
            }
        }
        Block::Table(rows) => {
            let cols = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
            let cell = c.style("table-cell", "", "<style:table-cell-properties fo:border=\"0.5pt solid #808080\" fo:padding=\"0.1cm\"/>".into());
            let mut o = format!("<table:table><table:table-column table:number-columns-repeated=\"{cols}\"/>");
            for row in rows {
                o += "<table:table-row>";
                for i in 0..cols {
                    let inner = row.get(i).map(|x| runs(x, c)).unwrap_or_default();
                    o += &format!("<table:table-cell table:style-name=\"{cell}\"><text:p>{inner}</text:p></table:table-cell>");
                }
                o += "</table:table-row>";
            }
            o + "</table:table>"
        }
        Block::Image { jpeg, width, height } => {
            c.images.push(jpeg.clone());
            let n = c.images.len();
            let w = (*width as f32 * 2.54 / 96.0).min(16.0);
            let h = w * *height as f32 / (*width).max(1) as f32;
            format!("<text:p><draw:frame text:anchor-type=\"as-char\" svg:width=\"{w:.2}cm\" svg:height=\"{h:.2}cm\"><draw:image xlink:href=\"Pictures/{n}.jpg\" xlink:type=\"simple\"/></draw:frame></text:p>")
        }
        Block::PageBreak => para(c, "fo:break-before=\"page\"", "", ""),
        Block::Rule => para(c, "fo:text-align=\"center\"", "", "* * *"),
    }
}

pub fn build(book: &Book) -> Vec<u8> {
    let mut c = Ctx::default();
    let mut body = String::new();
    let mut number = 0;
    if book.chapters.len() > 1 {
        body += &para(&mut c, "fo:text-align=\"center\"", "fo:font-size=\"28pt\" fo:font-weight=\"bold\"", &odt_text(&book.title));
        body += &para(&mut c, "fo:text-align=\"center\"", "", &odt_text(&book.author));
    }
    for (i, ch) in book.chapters.iter().enumerate() {
        let brk = if i > 0 || book.chapters.len() > 1 { "fo:break-before=\"page\"" } else { "" };
        let name = c.style("paragraph", "", format!("<style:paragraph-properties {brk}/><style:text-properties fo:font-size=\"20pt\" fo:font-weight=\"bold\"/>"));
        body += &format!("<text:h text:style-name=\"{name}\" text:outline-level=\"1\">{}</text:h>", odt_text(&ch.title));
        for b in &ch.blocks {
            body += &block(b, &mut c, &mut number);
        }
    }
    let autos: String = c.auto.iter().map(|(k, n)| format!("<style:style style:name=\"{n}\" {k}</style:style>")).collect();
    let mut z = Zip::default();
    z.add("mimetype", "application/vnd.oasis.opendocument.text");
    z.add("content.xml", format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><office:document-content {NS}><office:automatic-styles>{autos}</office:automatic-styles><office:body><office:text>{body}</office:text></office:body></office:document-content>"));
    let mut files = String::new();
    for (i, img) in c.images.iter().enumerate() {
        z.add(&format!("Pictures/{}.jpg", i + 1), img);
        files += &format!("<manifest:file-entry manifest:full-path=\"Pictures/{}.jpg\" manifest:media-type=\"image/jpeg\"/>", i + 1);
    }
    z.add("META-INF/manifest.xml", format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><manifest:manifest xmlns:manifest=\"urn:oasis:names:tc:opendocument:xmlns:manifest:1.0\" manifest:version=\"1.2\"><manifest:file-entry manifest:full-path=\"/\" manifest:media-type=\"application/vnd.oasis.opendocument.text\"/><manifest:file-entry manifest:full-path=\"content.xml\" manifest:media-type=\"text/xml\"/>{files}</manifest:manifest>"));
    z.finish()
}
