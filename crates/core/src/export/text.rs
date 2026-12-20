use crate::doc::*;
use crate::html::to_html;
use crate::util::esc;

pub fn html(book: &Book) -> String {
    let mut body = String::new();
    if book.chapters.len() > 1 {
        body += &format!("<h1 class=\"title\">{}</h1><p class=\"by\">{}</p>", esc(&book.title), esc(&book.author));
    }
    for ch in &book.chapters {
        body += &format!("<section><h1>{}</h1>{}</section>", esc(&ch.title), to_html(&ch.blocks));
    }
    format!("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{}</title>\
<style>body{{font:18px/1.6 Georgia,serif;max-width:40em;margin:auto;padding:24px}}.title,.by{{text-align:center}}section{{break-before:page}}img{{max-width:100%}}table{{border-collapse:collapse;width:100%}}td{{border:1px solid #888;padding:6px}}</style></head><body>{body}</body></html>", esc(&book.title))
}

fn md_runs(runs: &[Run]) -> String {
    let mut o = String::new();
    for r in runs {
        let lead = r.text.len() - r.text.trim_start().len();
        let core = r.text.trim();
        if core.is_empty() {
            o += &r.text;
            continue;
        }
        let mut t = core.replace('\\', "\\\\").replace('*', "\\*").replace('_', "\\_").replace('`', "\\`");
        if r.style.strike {
            t = format!("~~{t}~~");
        }
        if r.style.italic {
            t = format!("*{t}*");
        }
        if r.style.bold {
            t = format!("**{t}**");
        }
        if let Some(l) = &r.style.link {
            t = format!("[{t}]({l})");
        }
        o += &r.text[..lead];
        o += &t;
        o += &r.text[lead + core.len()..];
    }
    o.replace('\n', "  \n")
}

pub fn markdown(book: &Book) -> String {
    let mut o = String::new();
    if book.chapters.len() > 1 {
        o += &format!("% {}\n% {}\n\n", book.title, book.author);
    }
    for ch in &book.chapters {
        o += &format!("# {}\n\n", ch.title);
        let mut n = 0;
        for b in &ch.blocks {
            if !matches!(b, Block::Text { kind: Kind::Numbered(_), .. }) {
                n = 0;
            }
            match b {
                Block::Text { kind, runs, .. } => {
                    let t = md_runs(runs);
                    o += &match kind {
                        Kind::Paragraph => format!("{t}\n\n"),
                        Kind::Heading(l) => format!("{} {t}\n\n", "#".repeat((*l as usize + 1).min(6))),
                        Kind::Quote => format!("> {t}\n\n"),
                        Kind::Bullet(d) => format!("{}- {t}\n", "  ".repeat(*d as usize)),
                        Kind::Numbered(d) => {
                            n += 1;
                            format!("{}{n}. {t}\n", "   ".repeat(*d as usize))
                        }
                    };
                }
                Block::Table(rows) => {
                    for (i, row) in rows.iter().enumerate() {
                        o += &format!("| {} |\n", row.iter().map(|c| md_runs(c).replace('|', "\\|")).collect::<Vec<_>>().join(" | "));
                        if i == 0 {
                            o += &format!("|{}\n", " --- |".repeat(row.len()));
                        }
                    }
                    o += "\n";
                }
                Block::Image { .. } => o += "*[image]*\n\n",
                Block::PageBreak | Block::Rule => o += "* * *\n\n",
            }
        }
        o += "\n";
    }
    o
}

pub fn plain(book: &Book) -> String {
    let mut o = String::new();
    if book.chapters.len() > 1 {
        o += &format!("{}\n{}\n\n\n", book.title, book.author);
    }
    for ch in &book.chapters {
        o += &format!("{}\n\n", ch.title);
        for b in &ch.blocks {
            o += &b.plain();
            o += "\n\n";
        }
        o += "\n";
    }
    o
}
