use super::zip::Zip;
use crate::doc::*;
use crate::html::runs_html;
use crate::util::esc;

/// XHTML flavour of the chapter body; images become files in the package.
fn xhtml(blocks: &[Block], images: &mut Vec<Vec<u8>>) -> String {
    let mut o = String::new();
    let mut batch: Vec<Block> = Vec::new();
    let flush = |o: &mut String, batch: &mut Vec<Block>| {
        // runs_html only emits <br> as a void element; XML needs it closed.
        *o += &crate::html::to_html(batch).replace("<br>", "<br/>").replace("<hr>", "<hr/>");
        batch.clear();
    };
    for b in blocks {
        match b {
            Block::Image { jpeg, width, .. } => {
                flush(&mut o, &mut batch);
                images.push(jpeg.clone());
                o += &format!("<p><img src=\"img{}.jpg\" width=\"{width}\" alt=\"\"/></p>", images.len());
            }
            Block::PageBreak => {
                flush(&mut o, &mut batch);
                o += "<div style=\"page-break-after:always\"></div>";
            }
            Block::Table(rows) => {
                flush(&mut o, &mut batch);
                o += "<table>";
                for row in rows {
                    o += "<tr>";
                    for c in row {
                        o += &format!("<td>{}</td>", runs_html(c).replace("<br>", "<br/>"));
                    }
                    o += "</tr>";
                }
                o += "</table>";
            }
            other => batch.push(other.clone()),
        }
    }
    flush(&mut o, &mut batch);
    // &nbsp; is not defined in XML; the character itself is fine.
    o
}

pub fn build(book: &Book) -> Vec<u8> {
    let mut z = Zip::default();
    z.add("mimetype", "application/epub+zip");
    z.add("META-INF/container.xml", "<?xml version=\"1.0\"?><container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\"><rootfiles><rootfile full-path=\"OEBPS/content.opf\" media-type=\"application/oebps-package+xml\"/></rootfiles></container>");
    let page = |title: &str, body: &str| {
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><html xmlns=\"http://www.w3.org/1999/xhtml\"><head><title>{}</title><style>img{{max-width:100%}}td{{border:1px solid #888;padding:4px}}</style></head><body>{body}</body></html>", esc(title))
    };
    let (mut manifest, mut spine, mut nav, mut ncx) = (String::new(), String::new(), String::new(), String::new());
    let mut images = Vec::new();
    for (i, ch) in book.chapters.iter().enumerate() {
        let n = i + 1;
        let body = format!("<h1>{}</h1>{}", esc(&ch.title), xhtml(&ch.blocks, &mut images));
        z.add(&format!("OEBPS/ch{n}.xhtml"), page(&ch.title, &body));
        manifest += &format!("<item id=\"ch{n}\" href=\"ch{n}.xhtml\" media-type=\"application/xhtml+xml\"/>");
        spine += &format!("<itemref idref=\"ch{n}\"/>");
        nav += &format!("<li><a href=\"ch{n}.xhtml\">{}</a></li>", esc(&ch.title));
        ncx += &format!("<navPoint id=\"n{n}\" playOrder=\"{n}\"><navLabel><text>{}</text></navLabel><content src=\"ch{n}.xhtml\"/></navPoint>", esc(&ch.title));
    }
    for (i, img) in images.iter().enumerate() {
        let n = i + 1;
        z.add(&format!("OEBPS/img{n}.jpg"), img);
        manifest += &format!("<item id=\"img{n}\" href=\"img{n}.jpg\" media-type=\"image/jpeg\"/>");
    }
    let mut cover_meta = String::new();
    if let Some((jpeg, w, h)) = &book.cover {
        z.add("OEBPS/cover.jpg", jpeg);
        z.add("OEBPS/cover.xhtml", page(&book.title, &format!("<div style=\"text-align:center\"><img src=\"cover.jpg\" width=\"{w}\" height=\"{h}\" alt=\"Cover\" style=\"max-width:100%;height:auto\"/></div>")));
        manifest += "<item id=\"cover-img\" href=\"cover.jpg\" media-type=\"image/jpeg\" properties=\"cover-image\"/><item id=\"cover-page\" href=\"cover.xhtml\" media-type=\"application/xhtml+xml\"/>";
        spine = format!("<itemref idref=\"cover-page\"/>{spine}");
        cover_meta.push_str("<meta name=\"cover\" content=\"cover-img\"/>");
    }
    for g in &book.genres {
        cover_meta.push_str(&format!("<dc:subject>{}</dc:subject>", esc(g)));
    }
    if !book.synopsis.trim().is_empty() {
        cover_meta.push_str(&format!("<dc:description>{}</dc:description>", esc(book.synopsis.trim())));
    }
    // A stable identifier derived from title + author.
    let uid = format!("urn:hypen:{:08x}", crate::util::crc32(format!("{}\n{}", book.title, book.author).as_bytes()));
    z.add("OEBPS/nav.xhtml", format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\"><head><title>Contents</title></head><body><nav epub:type=\"toc\"><h1>Contents</h1><ol>{nav}</ol></nav></body></html>"));
    z.add("OEBPS/toc.ncx", format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><ncx xmlns=\"http://www.daisy.org/z3986/2005/ncx/\" version=\"2005-1\"><head><meta name=\"dtb:uid\" content=\"{uid}\"/></head><docTitle><text>{}</text></docTitle><navMap>{ncx}</navMap></ncx>", esc(&book.title)));
    z.add("OEBPS/content.opf", format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"id\">\
<metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:identifier id=\"id\">{uid}</dc:identifier><dc:title>{}</dc:title><dc:creator>{}</dc:creator><dc:language>en</dc:language>{cover_meta}<meta property=\"dcterms:modified\">2026-01-01T00:00:00Z</meta></metadata>\
<manifest><item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/><item id=\"ncx\" href=\"toc.ncx\" media-type=\"application/x-dtbncx+xml\"/>{manifest}</manifest><spine toc=\"ncx\">{spine}</spine></package>", esc(&book.title), esc(&book.author)));
    z.finish()
}
