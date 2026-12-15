//! Auto-format: returns small text edits (UTF-16 offsets, so they map 1:1 onto
//! ProseMirror positions) instead of rewriting whole blocks. Marks stay intact.

#[derive(Debug, PartialEq)]
pub struct Edit {
    pub from: usize,
    pub to: usize,
    pub text: String,
}

fn opens(prev: Option<char>) -> bool {
    match prev {
        None => true,
        Some(c) => c.is_whitespace() || "([{—–-“‘/".contains(c),
    }
}

fn is_scene_break(s: &str) -> bool {
    let t = s.trim();
    !t.is_empty() && t.chars().all(|c| "*-_#~= ".contains(c))
}

pub fn edits(s: &str) -> Vec<Edit> {
    if is_scene_break(s) {
        return vec![];
    }
    let ch: Vec<char> = s.chars().collect();
    let mut off = Vec::with_capacity(ch.len() + 1);
    let mut o = 0;
    for c in &ch {
        off.push(o);
        o += c.len_utf16();
    }
    off.push(o);

    let mut out = Vec::new();
    let mut i = 0;
    while i < ch.len() {
        let prev = if i > 0 { Some(ch[i - 1]) } else { None };
        match ch[i] {
            '"' => {
                let t = if opens(prev) { "“" } else { "”" };
                out.push(Edit { from: off[i], to: off[i + 1], text: t.into() });
                i += 1;
            }
            '\'' => {
                let t = if opens(prev) { "‘" } else { "’" };
                out.push(Edit { from: off[i], to: off[i + 1], text: t.into() });
                i += 1;
            }
            '-' => {
                let mut j = i;
                while j < ch.len() && ch[j] == '-' {
                    j += 1;
                }
                if j - i >= 2 {
                    let mut k = j;
                    while k < ch.len() && ch[k] == ' ' {
                        k += 1;
                    }
                    out.push(Edit { from: off[i], to: off[k], text: "—".into() });
                    j = k;
                }
                i = j;
            }
            '.' => {
                let mut j = i;
                while j < ch.len() && ch[j] == '.' {
                    j += 1;
                }
                if j - i >= 3 {
                    out.push(Edit { from: off[i], to: off[i + 3], text: "…".into() });
                }
                i = j;
            }
            ' ' | '\t' => {
                let mut j = i;
                while j < ch.len() && (ch[j] == ' ' || ch[j] == '\t') {
                    j += 1;
                }
                let before_punct = j < ch.len() && ",.;:!?".contains(ch[j]) && i > 0;
                let before_dash = i > 0 && j + 1 < ch.len() && ch[j] == '-' && ch[j + 1] == '-';
                if before_punct || before_dash {
                    out.push(Edit { from: off[i], to: off[j], text: String::new() });
                } else if j - i > 1 && i > 0 {
                    // leading indents are left alone
                    out.push(Edit { from: off[i], to: off[j], text: " ".into() });
                }
                i = j;
            }
            _ => i += 1,
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn apply(s: &str) -> String {
        let u: Vec<u16> = s.encode_utf16().collect();
        let mut res: Vec<u16> = Vec::new();
        let mut at = 0;
        for e in edits(s) {
            res.extend(&u[at..e.from]);
            res.extend(e.text.encode_utf16());
            at = e.to;
        }
        res.extend(&u[at..]);
        String::from_utf16(&res).unwrap()
    }

    #[test]
    fn quotes_and_dashes() {
        assert_eq!(apply("\"Don't go,\" she said -- quietly..."), "“Don’t go,” she said—quietly…");
    }
    #[test]
    fn spaces() {
        assert_eq!(apply("Hello  world , yes ."), "Hello world, yes.");
    }
    #[test]
    fn scene_break_untouched() {
        assert_eq!(apply("***"), "***");
        assert_eq!(apply("---"), "---");
    }
    #[test]
    fn astral() {
        assert_eq!(apply("😀 \"hi\""), "😀 “hi”");
    }
}
