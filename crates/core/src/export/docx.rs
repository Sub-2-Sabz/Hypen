use super::zip::Zip;
use crate::doc::*;
use crate::util::esc;

const NS: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" \
xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" \
xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" \
xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" \
xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"";
const XML: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

#[derive(Default)]
struct Ctx {
    rels: String,
    next: usize,
    media: Vec<(String, Vec<u8>)>,
}

impl Ctx {
    fn rel(&mut self, kind: &str, target: &str, external: bool) -> String {
        self.next += 1;
        let id = format!("rId{}", self.next + 10);
        let mode = if external { " TargetMode=\"External\"" } else { "" };
        self.rels += &format!("<Relationship Id=\"{id}\" Type=\"{REL}/{kind}\" Target=\"{}\"{mode}/>", esc(target));
        id
    }
}

fn run_xml(r: &Run) -> String {
    let s = &r.style;
    let mut p = String::new();
    if let Some(f) = &s.font {
        p += &format!("<w:rFonts w:ascii=\"{f}\" w:hAnsi=\"{f}\" w:cs=\"{f}\"/>");
    }
    for (on, tag) in [(s.bold, "<w:b/>"), (s.italic, "<w:i/>"), (s.strike, "<w:strike/>")] {
        if on {
            p += tag;
        }
    }
    if let Some(c) = &s.color {
        p += &format!("<w:color w:val=\"{c}\"/>");
    }
    if let Some(n) = s.size {
        p += &format!("<w:sz w:val=\"{0}\"/><w:szCs w:val=\"{0}\"/>", n * 2);
    }
    if s.underline || s.link.is_some() {
        p += "<w:u w:val=\"single\"/>";
    }
    if let Some(c) = &s.highlight {
        p += &format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{c}\"/>");
    }
    if s.sup {
        p += "<w:vertAlign w:val=\"superscript\"/>";
    } else if s.sub {
        p += "<w:vertAlign w:val=\"subscript\"/>";
    }
    let mut body = String::new();
    for (i, part) in r.text.split('\n').enumerate() {
        if i > 0 {
            body += "<w:br/>";
        }
        for (j, t) in part.split('\t').enumerate() {
            if j > 0 {
                body += "<w:tab/>";
            }
            if !t.is_empty() {
                body += &format!("<w:t xml:space=\"preserve\">{}</w:t>", esc(t));
            }
        }
    }
    format!("<w:r><w:rPr>{p}</w:rPr>{body}</w:r>")
}

fn runs_xml(runs: &[Run], ctx: &mut Ctx) -> String {
    let mut out = String::new();
    for r in runs {
        match &r.style.link {
            Some(url) => {
                let id = ctx.rel("hyperlink", url, true);
                out += &format!("<w:hyperlink r:id=\"{id}\">{}</w:hyperlink>", run_xml(r));
            }
            None => out += &run_xml(r),
        }
    }
    out
}

fn para(style: &str, extra: &str, inner: &str) -> String {
    format!("<w:p><w:pPr><w:pStyle w:val=\"{style}\"/>{extra}</w:pPr>{inner}</w:p>")
}

fn block_xml(b: &Block, ctx: &mut Ctx) -> String {
    match b {
        Block::Text { kind, align, runs } => {
            let (style, num) = match kind {
                Kind::Paragraph => ("Normal".to_string(), None),
                Kind::Heading(n) => (format!("Heading{}", n.clamp(&1, &3)), None),
                Kind::Quote => ("Quote".to_string(), None),
                Kind::Bullet(d) => ("ListParagraph".to_string(), Some((*d, 1))),
                Kind::Numbered(d) => ("ListParagraph".to_string(), Some((*d, 2))),
            };
            let mut extra = String::new();
            if let Some((level, id)) = num {
                extra += &format!("<w:numPr><w:ilvl w:val=\"{level}\"/><w:numId w:val=\"{id}\"/></w:numPr>");
            }
            extra += match align {
                Align::Left => "",
                Align::Center => "<w:jc w:val=\"center\"/>",
                Align::Right => "<w:jc w:val=\"right\"/>",
                Align::Justify => "<w:jc w:val=\"both\"/>",
            };
            let inner = runs_xml(runs, ctx);
            para(&style, &extra, &inner)
        }
        Block::Table(rows) => {
            let cols = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
            let side = |n: &str| format!("<w:{n} w:val=\"single\" w:sz=\"4\" w:color=\"808080\"/>");
            let borders: String = ["top", "left", "bottom", "right", "insideH", "insideV"].iter().map(|n| side(n)).collect();
            let mut x = format!("<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr><w:tblGrid>");
            x += &format!("<w:gridCol w:w=\"{}\"/>", 9000 / cols).repeat(cols);
            x += "</w:tblGrid>";
            for row in rows {
                x += "<w:tr>";
                for i in 0..cols {
                    let inner = row.get(i).map(|c| runs_xml(c, ctx)).unwrap_or_default();
                    x += &format!("<w:tc><w:tcPr/><w:p>{inner}</w:p></w:tc>");
                }
                x += "</w:tr>";
            }
            x + "</w:tbl>"
        }
        Block::Image { jpeg, width, height } => {
            let n = ctx.media.len() + 1;
            let name = format!("media/image{n}.jpg");
            ctx.media.push((name.clone(), jpeg.clone()));
            let id = ctx.rel("image", &name, false);
            // 9525 EMU per CSS pixel; cap at the 6 inch text width.
            let mut cx = *width as u64 * 9525;
            let mut cy = *height as u64 * 9525;
            let max = 5_486_400;
            if cx > max {
                cy = cy * max / cx;
                cx = max;
            }
            format!("<w:p><w:r><w:drawing><wp:inline><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{n}\" name=\"Picture {n}\"/>\
<a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic>\
<pic:nvPicPr><pic:cNvPr id=\"{n}\" name=\"image{n}.jpg\"/><pic:cNvPicPr/></pic:nvPicPr>\
<pic:blipFill><a:blip r:embed=\"{id}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>\
<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr>\
</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>")
        }
        Block::PageBreak => "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>".into(),
        Block::Rule => para("Normal", "<w:jc w:val=\"center\"/>", "<w:r><w:t>* * *</w:t></w:r>"),
    }
}

fn styles(font: &str) -> String {
    let style = |id: &str, name: &str, ppr: &str, rpr: &str| {
        format!("<w:style w:type=\"paragraph\" w:styleId=\"{id}\"><w:name w:val=\"{name}\"/><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>")
    };
    let mut x = format!("{XML}<w:styles {NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"{font}\" w:hAnsi=\"{font}\" w:cs=\"{font}\"/><w:sz w:val=\"24\"/></w:rPr></w:rPrDefault>\
<w:pPrDefault><w:pPr><w:spacing w:after=\"160\" w:line=\"300\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>");
    x += &style("Normal", "Normal", "", "");
    x += &style("Title", "Title", "<w:jc w:val=\"center\"/><w:spacing w:before=\"2800\"/>", "<w:b/><w:sz w:val=\"56\"/>");
    for (i, size) in [36, 30, 26].iter().enumerate() {
        let n = i + 1;
        x += &style(
            &format!("Heading{n}"),
            &format!("heading {n}"),
            &format!("<w:keepNext/><w:spacing w:before=\"240\"/><w:outlineLvl w:val=\"{i}\"/>"),
            &format!("<w:b/><w:sz w:val=\"{size}\"/>"),
        );
    }
    x += &style("Quote", "Quote", "<w:ind w:left=\"720\" w:right=\"720\"/>", "<w:i/>");
    x += &style("ListParagraph", "List Paragraph", "<w:spacing w:after=\"60\"/>", "");
    x + "</w:styles>"
}

fn numbering() -> String {
    let abs = |id: u8, bullet: bool| {
        let mut x = format!("<w:abstractNum w:abstractNumId=\"{id}\">");
        for l in 0..6 {
            let (fmt, text) = if bullet { ("bullet", "•".to_string()) } else { ("decimal", format!("%{}.", l + 1)) };
            x += &format!("<w:lvl w:ilvl=\"{l}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{fmt}\"/><w:lvlText w:val=\"{text}\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>", 720 * (l + 1));
        }
        x + "</w:abstractNum>"
    };
    format!("{XML}<w:numbering {NS}>{}{}<w:num w:numId=\"1\"><w:abstractNumId w:val=\"0\"/></w:num><w:num w:numId=\"2\"><w:abstractNumId w:val=\"1\"/></w:num></w:numbering>", abs(0, true), abs(1, false))
}

pub fn build(book: &Book) -> Vec<u8> {
    let mut ctx = Ctx::default();
    let mut body = String::new();
    if let Some((jpeg, w, h)) = &book.cover {
        body += &block_xml(&Block::Image { jpeg: jpeg.clone(), width: *w, height: *h }, &mut ctx);
        body += &block_xml(&Block::PageBreak, &mut ctx);
    }
    if book.chapters.len() > 1 || book.cover.is_some() {
        body += &para("Title", "", &format!("<w:r><w:t>{}</w:t></w:r>", esc(&book.title)));
        body += &para("Normal", "<w:jc w:val=\"center\"/>", &format!("<w:r><w:t>{}</w:t></w:r>", esc(&book.author)));
    }
    for (i, ch) in book.chapters.iter().enumerate() {
        if i > 0 || book.chapters.len() > 1 {
            body += &block_xml(&Block::PageBreak, &mut ctx);
        }
        body += &para("Heading1", "", &format!("<w:r><w:t>{}</w:t></w:r>", esc(&ch.title)));
        for b in &ch.blocks {
            body += &block_xml(b, &mut ctx);
        }
    }
    let footer_id = ctx.rel("footer", "footer1.xml", false);
    let document = format!("{XML}<w:document {NS}><w:body>{body}<w:sectPr><w:footerReference w:type=\"default\" r:id=\"{footer_id}\"/>\
<w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>");
    let footer = format!("{XML}<w:ftr {NS}><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:fldSimple w:instr=\"PAGE\"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>");

    let ct = "application/vnd.openxmlformats-officedocument.wordprocessingml";
    let mut z = Zip::default();
    z.add("[Content_Types].xml", format!("{XML}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/>\
<Override PartName=\"/word/document.xml\" ContentType=\"{ct}.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"{ct}.styles+xml\"/>\
<Override PartName=\"/word/numbering.xml\" ContentType=\"{ct}.numbering+xml\"/><Override PartName=\"/word/footer1.xml\" ContentType=\"{ct}.footer+xml\"/></Types>"));
    z.add("_rels/.rels", format!("{XML}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL}/officeDocument\" Target=\"word/document.xml\"/></Relationships>"));
    z.add("word/document.xml", document);
    z.add("word/styles.xml", styles(if book.font.is_empty() { "Georgia" } else { &book.font }));
    z.add("word/numbering.xml", numbering());
    z.add("word/footer1.xml", footer);
    z.add("word/_rels/document.xml.rels", format!("{XML}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"{REL}/styles\" Target=\"styles.xml\"/><Relationship Id=\"rId2\" Type=\"{REL}/numbering\" Target=\"numbering.xml\"/>{}</Relationships>", ctx.rels));
    for (name, data) in &ctx.media {
        z.add(&format!("word/{name}"), data);
    }
    z.finish()
}
