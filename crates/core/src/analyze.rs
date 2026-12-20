//! Writing statistics, style hints and story continuity checks (offline).
use crate::json::Json;
use std::collections::{HashMap, HashSet};

pub struct Issue {
    pub kind: &'static str,
    /// "error" | "warn" | "hint"
    pub level: &'static str,
    pub start: usize,
    pub end: usize,
    pub message: String,
    pub fix: Option<String>,
}

impl Issue {
    pub fn to_json(&self) -> Json {
        Json::obj([
            ("kind", Json::str(self.kind)),
            ("level", Json::str(self.level)),
            ("s", Json::Num(self.start as f64)),
            ("e", Json::Num(self.end as f64)),
            ("msg", Json::str(self.message.clone())),
            ("fix", self.fix.clone().map(Json::Str).unwrap_or(Json::Null)),
        ])
    }
}

const STOP: [&str; 40] = [
    "about", "after", "again", "against", "because", "before", "being", "could", "every", "first", "going", "their", "there",
    "these", "they", "this", "those", "through", "under", "until", "where", "which", "while", "would", "should", "other",
    "another", "around", "between", "never", "still", "something", "himself", "herself", "itself", "thing", "things", "without", "toward", "though",
];
const FILLERS: [&str; 8] = ["very", "really", "just", "suddenly", "literally", "basically", "actually", "quite"];
const TAGS: [&str; 10] = ["said", "asked", "replied", "whispered", "shouted", "muttered", "answered", "called", "added", "cried"];
const SUBJ: [&str; 8] = ["he", "she", "they", "i", "we", "it", "you", "someone"];

struct Word {
    s: usize,
    e: usize,
    text: String,
}

fn words(chars: &[char], u16: &[usize]) -> Vec<Word> {
    crate::spell::tokenize(chars)
        .into_iter()
        .map(|(s, e)| Word { s: u16[s], e: u16[e], text: chars[s..e].iter().collect::<String>().to_lowercase().replace('’', "'") })
        .collect()
}

fn offsets(chars: &[char]) -> Vec<usize> {
    let mut v = Vec::with_capacity(chars.len() + 1);
    let mut a = 0;
    for c in chars {
        v.push(a);
        a += c.len_utf16();
    }
    v.push(a);
    v
}

fn ws_gap_is_spaces(chars: &[char], u: &[usize], from: usize, to: usize) -> bool {
    let i = u.partition_point(|&x| x < from);
    let j = u.partition_point(|&x| x < to);
    chars[i..j].iter().all(|c| *c == ' ')
}

fn syllables(w: &str) -> usize {
    let mut n = 0;
    let mut prev = false;
    for c in w.chars() {
        let v = "aeiouy".contains(c);
        if v && !prev {
            n += 1;
        }
        prev = v;
    }
    if w.ends_with('e') && n > 1 && !w.ends_with("le") {
        n -= 1;
    }
    n.max(1)
}

/// Sentences as (start, end) char indexes.
fn sentences(chars: &[char]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let (mut start, mut i) = (0, 0);
    while i < chars.len() {
        if matches!(chars[i], '.' | '!' | '?' | '…' | '\n') {
            let mut j = i + 1;
            while j < chars.len() && matches!(chars[j], '.' | '!' | '?' | '…' | '”' | '"' | '’' | ')') {
                j += 1;
            }
            if j >= chars.len() || chars[j].is_whitespace() {
                if chars[start..j].iter().any(|c| c.is_alphanumeric()) {
                    out.push((start, j));
                }
                while j < chars.len() && chars[j].is_whitespace() {
                    j += 1;
                }
                start = j;
                i = j;
                continue;
            }
        }
        i += 1;
    }
    if chars[start.min(chars.len())..].iter().any(|c| c.is_alphanumeric()) {
        out.push((start, chars.len()));
    }
    out
}

pub fn stats(text: &str) -> Json {
    let chars: Vec<char> = text.chars().collect();
    let u = offsets(&chars);
    let ws = words(&chars, &u);
    let sents = sentences(&chars);
    let paragraphs = text.split('\n').filter(|p| p.trim().len() > 0).count();
    let syl: usize = ws.iter().map(|w| syllables(&w.text)).sum();
    let n = ws.len().max(1) as f64;
    let s = sents.len().max(1) as f64;
    let flesch = 206.835 - 1.015 * (n / s) - 84.6 * (syl as f64 / n);
    let mut quoted = 0usize;
    let mut inside = false;
    for c in &chars {
        if matches!(c, '“' | '”' | '"') {
            inside = !inside;
        } else if inside {
            quoted += 1;
        }
    }
    let wc = crate::doc::word_count(text);
    Json::obj([
        ("words", Json::Num(wc as f64)),
        ("chars", Json::Num(chars.iter().filter(|c| !c.is_whitespace()).count() as f64)),
        ("sentences", Json::Num(sents.len() as f64)),
        ("paragraphs", Json::Num(paragraphs as f64)),
        ("minutes", Json::Num((wc as f64 / 238.0 * 10.0).ceil() / 10.0)),
        ("avg_sentence", Json::Num((n / s * 10.0).round() / 10.0)),
        ("dialogue", Json::Num((quoted as f64 / chars.len().max(1) as f64 * 100.0).round())),
        ("readability", Json::Num(flesch.clamp(0.0, 100.0).round())),
    ])
}

/// Style and mechanical problems, with UTF-16 offsets into `text`.
pub fn analyze(text: &str) -> Vec<Issue> {
    let chars: Vec<char> = text.chars().collect();
    let u = offsets(&chars);
    let ws = words(&chars, &u);
    let mut out = Vec::new();

    for i in 1..ws.len() {
        let (a, b) = (&ws[i - 1], &ws[i]);
        let gap_ok = text.is_char_boundary(0) && !chars[..].is_empty();
        if gap_ok && a.text == b.text && a.text.chars().count() > 1 && !["had", "that", "very", "bye", "no", "so", "ha", "knock", "tick", "go"].contains(&a.text.as_str()) {
            // only when separated by whitespace alone
            if b.s - a.e <= 3 && b.s > a.e && text.is_char_boundary(0) && ws_gap_is_spaces(&chars, &u, a.e, b.s) {
                out.push(Issue { kind: "repeat", level: "warn", start: a.e, end: b.e, message: format!("Repeated word “{}”", b.text), fix: Some(String::new()) });
            }
        }
    }

    for w in &ws {
        if FILLERS.contains(&w.text.as_str()) {
            out.push(Issue { kind: "filler", level: "hint", start: w.s, end: w.e, message: format!("“{}” is often filler. Try cutting or using a stronger word.", w.text), fix: None });
        }
    }
    for i in 0..ws.len().saturating_sub(1) {
        if matches!(ws[i].text.as_str(), "started" | "began" | "starts" | "begins") && ws[i + 1].text == "to" {
            out.push(Issue { kind: "filler", level: "hint", start: ws[i].s, end: ws[i + 1].e, message: "“started to” can usually be just the verb.".into(), fix: None });
        }
    }
    // Passive: was/were + -ed + by
    for i in 0..ws.len().saturating_sub(2) {
        if matches!(ws[i].text.as_str(), "was" | "were" | "is" | "are" | "been") && ws[i + 1].text.ends_with("ed") && ws[i + 1].text.len() > 4 {
            let by = (2..=3).any(|k| ws.get(i + k).is_some_and(|w| w.text == "by"));
            if by {
                out.push(Issue { kind: "passive", level: "hint", start: ws[i].s, end: ws[i + 1].e, message: "Passive voice. Who does the action?".into(), fix: None });
            }
        }
    }
    // Echoes: a distinctive word used three times in 40 words.
    let mut recent: HashMap<&str, Vec<usize>> = HashMap::new();
    let mut flagged: HashSet<usize> = HashSet::new();
    for (i, w) in ws.iter().enumerate() {
        if w.text.chars().count() < 5 || STOP.contains(&w.text.as_str()) {
            continue;
        }
        let list = recent.entry(w.text.as_str()).or_default();
        list.retain(|&j| i - j <= 40);
        list.push(i);
        if list.len() >= 3 && flagged.insert(i) {
            out.push(Issue { kind: "echo", level: "hint", start: w.s, end: w.e, message: format!("“{}” appears 3 times in a short span.", w.text), fix: None });
        }
    }
    // Long sentences.
    for (s, e) in sentences(&chars) {
        let lo = ws.partition_point(|w| w.s < u[s]);
        let hi = ws.partition_point(|w| w.e <= u[e]);
        let n = hi.saturating_sub(lo);
        if n > 45 {
            out.push(Issue { kind: "long", level: "hint", start: u[s], end: u[e.min(chars.len())], message: format!("{n}-word sentence. Consider splitting it."), fix: None });
        }
    }
    // Dialogue: tag after a closing quote needs a comma, and quotes must balance per paragraph.
    let mut pstart = 0;
    for para in text.split('\n') {
        let pc: Vec<char> = para.chars().collect();
        let base = u[pstart];
        let (mut open, mut close, mut straight) = (0, 0, 0);
        for c in &pc {
            match c {
                '“' => open += 1,
                '”' => close += 1,
                '"' => straight += 1,
                _ => {}
            }
        }
        let unbalanced = open != close || straight % 2 == 1;
        if unbalanced && !pc.is_empty() {
            let first = pc.iter().position(|c| matches!(c, '“' | '"' | '”')).unwrap_or(0);
            let s = base + pc[..first].iter().map(|c| c.len_utf16()).sum::<usize>();
            out.push(Issue { kind: "quote", level: "warn", start: s, end: s + 1, message: "This paragraph has an unclosed quotation mark.".into(), fix: None });
        }
        for i in 1..pc.len() {
            if pc[i] == '”' && pc[i - 1].is_alphabetic() {
                let rest: String = pc[i + 1..].iter().collect();
                let mut it = rest.split_whitespace();
                if let (Some(a), Some(b)) = (it.next(), it.next()) {
                    let (a, b) = (a.to_lowercase(), b.trim_matches(|c: char| !c.is_alphabetic()).to_lowercase());
                    if SUBJ.contains(&a.as_str()) && TAGS.contains(&b.as_str()) {
                        let s = base + pc[..i].iter().map(|c| c.len_utf16()).sum::<usize>();
                        out.push(Issue { kind: "tag", level: "warn", start: s - 1, end: s + 1, message: "Add a comma before the closing quote when a dialogue tag follows.".into(), fix: Some(",”".into()) });
                    }
                }
            }
        }
        pstart += pc.len() + 1;
    }
    out.sort_by_key(|i| (i.start, i.end));
    out.truncate(600);
    out
}

pub struct Character {
    pub name: String,
    pub names: Vec<String>,
    pub eyes: String,
    pub hair: String,
    pub status: String,
}

pub struct Chap {
    pub title: String,
    pub text: String,
}

const COLORS: [&str; 16] = [
    "blue", "green", "brown", "gray", "grey", "hazel", "amber", "black", "red", "golden", "silver", "violet", "blonde", "white", "auburn", "dark",
];
const DEATH: [&str; 8] = ["died", "killed", "dead", "murdered", "funeral", "corpse", "slain", "executed"];
const ACTIVE: [&str; 14] = ["said", "asked", "smiled", "walked", "laughed", "nodded", "replied", "shouted", "grinned", "ran", "stood", "turned", "whispered", "sighed"];

fn sentence_list(text: &str) -> Vec<(usize, String)> {
    let chars: Vec<char> = text.chars().collect();
    let u = offsets(&chars);
    sentences(&chars).into_iter().map(|(s, e)| (u[s], chars[s..e].iter().collect())).collect()
}

fn attr_in(sentence_lower: &str, noun: &str) -> Option<String> {
    let ws: Vec<&str> = sentence_lower.split(|c: char| !c.is_alphabetic() && c != '-').filter(|w| !w.is_empty()).collect();
    for (i, w) in ws.iter().enumerate() {
        if *w == noun || w.ends_with(&format!("-{noun}")) {
            let mut k = i;
            while k > 0 && i - k < 3 {
                k -= 1;
                let cand = ws[k];
                if COLORS.contains(&cand) && cand != "dark" {
                    return Some(if cand == "grey" { "gray".into() } else { cand.to_string() });
                }
            }
        }
        if let Some(stem) = w.strip_suffix("-eyed") {
            if noun == "eyes" && COLORS.contains(&stem) {
                return Some(stem.to_string());
            }
        }
    }
    None
}

/// Cross-chapter checks against the story bible. Messages are hedged: they are leads, not verdicts.
pub fn continuity(chapters: &[Chap], cast: &[Character]) -> Vec<Json> {
    let mut found: Vec<Json> = Vec::new();
    let mut push = |ch: usize, pos: usize, level: &str, kind: &str, msg: String, quote: &str| {
        found.push(Json::obj([
            ("chapter", Json::Num(ch as f64)),
            ("s", Json::Num(pos as f64)),
            ("level", Json::str(level)),
            ("kind", Json::str(kind)),
            ("msg", Json::Str(msg)),
            ("quote", Json::Str(quote.chars().take(140).collect())),
        ]));
    };
    for c in cast {
        let names: Vec<String> = std::iter::once(c.name.clone()).chain(c.names.iter().cloned()).filter(|n| !n.trim().is_empty()).map(|n| n.to_lowercase()).collect();
        if names.is_empty() {
            continue;
        }
        let mut seen: HashMap<&str, (String, usize)> = HashMap::new(); // attr -> (value, chapter)
        for (k, v) in [("eyes", &c.eyes), ("hair", &c.hair)] {
            if !v.trim().is_empty() {
                seen.insert(k, (v.trim().to_lowercase().replace("grey", "gray"), usize::MAX));
            }
        }
        let mut death: Option<(usize, usize)> = None;
        for (ci, ch) in chapters.iter().enumerate() {
            for (pos, sent) in sentence_list(&ch.text) {
                let low = sent.to_lowercase().replace('’', "'");
                let has_name = |low: &str| names.iter().any(|n| low.split(|c: char| !c.is_alphanumeric() && c != '\'').any(|w| w == n || w.strip_suffix("'s") == Some(n.as_str())));
                if !has_name(&low) {
                    continue;
                }
                for noun in ["eyes", "hair"] {
                    if !low.contains(noun) && !low.contains(&format!("{}ed", &noun[..3])) {
                        continue;
                    }
                    if let Some(val) = attr_in(&low, noun) {
                        match seen.get(noun) {
                            Some((old, from)) if *old != val && !(*old == "golden" && val == "blonde") && !(*old == "blonde" && val == "golden") => {
                                let src = if *from == usize::MAX { "the story bible".to_string() } else { format!("chapter {}", from + 1) };
                                push(ci, pos, "warn", "continuity", format!("{}'s {noun} are {val} here, but {old} in {src}.", c.name), &sent);
                            }
                            None => {
                                seen.insert(if noun == "eyes" { "eyes" } else { "hair" }, (val, ci));
                            }
                            _ => {}
                        }
                    }
                }
                let dead_status = c.status.to_lowercase().contains("dead") || c.status.to_lowercase().contains("deceased");
                let dies_here = DEATH.iter().any(|d| low.split(|c: char| !c.is_alphabetic()).any(|w| w == *d))
                    && names.iter().any(|n| low.contains(n.as_str()))
                    && !low.contains('"')
                    && !low.contains('“');
                if death.is_none() && dies_here {
                    death = Some((ci, pos));
                } else if let Some((dc, dp)) = death {
                    let acts = ACTIVE.iter().any(|a| low.split(|c: char| !c.is_alphabetic()).any(|w| w == *a));
                    if acts && (ci > dc || pos > dp) && !low.contains("remember") && !low.contains("once ") {
                        push(ci, pos, "warn", "timeline", format!("{} appears active here, but seems to die in chapter {}. Flashback, or a slip?", c.name, dc + 1), &sent);
                    }
                } else if dead_status && ACTIVE.iter().any(|a| low.split(|c: char| !c.is_alphabetic()).any(|w| w == *a)) {
                    push(ci, pos, "warn", "timeline", format!("{} is marked deceased in your story bible, but acts here.", c.name), &sent);
                }
            }
        }
    }
    found
}
