//! Live autocorrect (one small edit per keystroke) and whole-text auto format.
use crate::json::Json;
use crate::spell::{apply_case, is_word_char, known, norm, rank, safe_fix, typo_fix};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Debug)]
pub struct Opts {
    pub smart_quotes: bool,
    pub dashes: bool,
    pub ellipsis: bool,
    pub capitalize: bool,
    pub typos: bool,
    pub spacing: bool,
    /// a/an agreement, doubled little words ("the the"), stuck caps ("THe", "tHE").
    pub grammar: bool,
    /// Also accept a unique near-miss spelling fix.
    pub aggressive: bool,
    /// Corrections the writer made by hand, lowercase word -> replacement. Applied before anything else.
    pub learned: HashMap<String, String>,
}

impl Default for Opts {
    fn default() -> Self {
        Opts { smart_quotes: true, dashes: true, ellipsis: true, capitalize: true, typos: true, spacing: true, grammar: true, aggressive: false, learned: HashMap::new() }
    }
}

impl Opts {
    pub fn from_json(j: &Json) -> Opts {
        let d = Opts::default();
        let f = |k: &str, dv: bool| match j.get(k) {
            Json::Bool(b) => *b,
            _ => dv,
        };
        Opts {
            smart_quotes: f("smart_quotes", d.smart_quotes),
            dashes: f("dashes", d.dashes),
            ellipsis: f("ellipsis", d.ellipsis),
            capitalize: f("capitalize", d.capitalize),
            typos: f("typos", d.typos),
            spacing: f("spacing", d.spacing),
            grammar: f("grammar", d.grammar),
            aggressive: f("aggressive", d.aggressive),
            learned: match j.get("learned") {
                Json::Obj(m) => m.iter().filter_map(|(k, v)| match v { Json::Str(t) if !k.is_empty() && !t.is_empty() => Some((k.to_lowercase(), t.clone())), _ => None }).collect(),
                _ => HashMap::new(),
            },
        }
    }
}

/// Replace UTF-16 range `from..to` of the text with `text`.
#[derive(Debug, PartialEq)]
pub struct Edit {
    pub from: usize,
    pub to: usize,
    pub text: String,
}

fn u16len(s: &str) -> usize {
    s.encode_utf16().count()
}

const ABBREV: [&str; 14] = ["mr.", "mrs.", "ms.", "dr.", "st.", "vs.", "etc.", "e.g.", "i.e.", "jr.", "sr.", "prof.", "no.", "approx."];

fn opens(prev: Option<char>) -> bool {
    prev.is_none_or(|c| c.is_whitespace() || "([{—–“‘-/".contains(c))
}

/// True when a word placed after `prefix` begins a sentence.
fn sentence_start(prefix: &str) -> bool {
    let p = prefix.trim_end_matches(['“', '"', '‘', '(', '[']);
    let quoted = p.len() != prefix.len();
    let t = p.trim_end_matches(' ');
    if t.is_empty() || t.ends_with('\n') {
        return true;
    }
    if quoted && t.len() == p.len() {
        // A quote opening right after `. ` or at a paragraph start.
        return false;
    }
    if t.len() == p.len() {
        return false; // no space yet: mid-token
    }
    let last = t.chars().last().unwrap_or(' ');
    if !matches!(last, '.' | '!' | '?') {
        return false;
    }
    let token = t.rsplit(char::is_whitespace).next().unwrap_or("").to_lowercase();
    let token = token.trim_start_matches(['“', '"', '(', '‘']);
    if ABBREV.contains(&token) || token.trim_end_matches(['.', '!', '?']).contains('.') {
        return false;
    }
    true
}

fn cap_first(w: &str) -> String {
    let mut it = w.chars();
    it.next().map(|f| f.to_uppercase().collect::<String>() + it.as_str()).unwrap_or_default()
}

const DATES: [&str; 17] = [
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "april", "june", "july",
    "september", "october", "november", "december", "wednesdays",
];

/// "THe" -> "The" and "tHE" -> "The" (caps lock or a slow shift key). Only when the lowercase form is a real word.
fn repair_caps(word: &str, extra: &HashSet<String>) -> Option<String> {
    let c: Vec<char> = word.chars().collect();
    if c.len() < 3 || !c.iter().all(|x| x.is_alphabetic()) {
        return None;
    }
    let lower = word.to_lowercase();
    let tail_lower = c[2..].iter().all(|x| x.is_lowercase());
    let stuck = c[0].is_uppercase() && c[1].is_uppercase() && tail_lower;
    let flipped = c[0].is_lowercase() && c[1..].iter().all(|x| x.is_uppercase());
    if !(stuck || flipped) || extra.contains(&lower) {
        return None;
    }
    let r = rank(&lower);
    // Short words need to be very common, so "IDs" or "PCs" are left alone.
    if r == 2 || (r == 1 && c.len() >= 5) {
        return Some(cap_first(&lower));
    }
    None
}

const REPEATABLE: [&str; 22] = [
    "the", "a", "an", "to", "of", "and", "in", "it", "for", "on", "at", "as", "but", "or", "was", "with", "her", "his", "my", "you", "we", "they",
];

/// When `word` repeats the last word of `prefix` ("the the"), the char index where the first copy ends.
fn repeat_cut(prefix: &str, word: &str) -> Option<usize> {
    let lw = word.to_lowercase();
    if !REPEATABLE.contains(&lw.as_str()) {
        return None;
    }
    let body = prefix.strip_suffix(' ')?;
    if body.ends_with(' ') {
        return None;
    }
    let prev = body.rsplit(|c: char| !(c.is_alphabetic() || c == '\'' || c == '’')).next()?;
    (prev.to_lowercase() == lw && prev.chars().count() == lw.chars().count()).then(|| body.len())
}

fn needs_an(word: &str) -> Option<bool> {
    let w = word.to_lowercase();
    if word.chars().filter(|c| c.is_uppercase()).count() >= 2 || w.len() < 2 || !w.chars().all(|c| c.is_alphabetic() || c == '\'' || c == '’') {
        return None; // acronyms and odd tokens are left to the writer
    }
    const AN: [&str; 6] = ["hour", "honest", "honor", "honour", "heir", "unimportant"];
    const A: [&str; 17] = [
        "one", "once", "use", "usu", "uti", "uku", "ufo", "eu", "ewe", "ubi", "unanim", "uran", "urol", "uter", "unic", "unif", "univ",
    ];
    if AN.iter().any(|p| w.starts_with(p)) || w.starts_with("unin") || w.starts_with("unid") || w.starts_with("unim") {
        return Some(true);
    }
    if A.iter().any(|p| w.starts_with(p)) || ["unit", "union", "uniq", "unis", "unil"].iter().any(|p| w.starts_with(p)) {
        return Some(false);
    }
    let f = w.chars().next()?;
    Some("aeiou".contains(f))
}

/// "a apple" -> "an apple": the byte range of the article at the end of `prefix` and its replacement.
fn article_fix(prefix: &str, word: &str) -> Option<(usize, usize, String)> {
    let body = prefix.strip_suffix(' ')?;
    let start = body.rfind(|c: char| !c.is_alphabetic()).map(|i| i + body[i..].chars().next().map_or(1, char::len_utf8)).unwrap_or(0);
    let art = &body[start..];
    if !matches!(art, "a" | "an" | "A" | "An") {
        return None;
    }
    if body[..start].ends_with(['-', '/', '\'']) {
        return None;
    }
    let an = needs_an(word)?;
    let want = match (art.starts_with('A'), an) {
        (false, false) => "a",
        (false, true) => "an",
        (true, false) => "A",
        (true, true) => "An",
    };
    (want != art).then(|| (start, start + art.len(), want.to_string()))
}

/// The corrected form of a word typed after `prefix`, if any.
fn fix_word(word: &str, prefix: &str, o: &Opts, extra: &HashSet<String>, boundary_is_space: bool) -> String {
    let lw = norm(word);
    let mut w = word.to_string();
    if o.grammar {
        if let Some(f) = repair_caps(word, extra) {
            w = f;
        }
    }
    if o.capitalize && DATES.contains(&lw.as_str()) && !extra.contains(&lw) {
        w = cap_first(&w);
    }
    if o.capitalize && (lw == "i" || ["i'm", "i'll", "i've", "i'd"].contains(&lw.as_str())) {
        w = cap_first(&w);
    }
    if let Some(t) = o.learned.get(&lw) {
        w = apply_case(word, t);
    } else if o.typos && !extra.contains(&lw) && (!known(&lw, extra) || typo_fix(&lw).is_some()) {
        if let Some(f) = safe_fix(word, extra, o.aggressive) {
            w = f;
        }
    }
    if o.capitalize && boundary_is_space && w.chars().next().is_some_and(char::is_lowercase) && sentence_start(prefix) {
        w = cap_first(&w);
    }
    if o.smart_quotes {
        w = w.replace('\'', "’");
    }
    if w.starts_with("a ") && word.chars().next().is_some_and(char::is_uppercase) {
        w = apply_case(word, &w);
    }
    w
}


/// Two-word mistakes that spell-checkers miss because every word is real: (first, second) -> (first, second).
const PHRASES: &[(&str, &str, &str, &str)] = &[
    ("should", "of", "should", "have"), ("could", "of", "could", "have"), ("would", "of", "would", "have"), ("must", "of", "must", "have"), ("might", "of", "might", "have"),
    ("your", "welcome", "you're", "welcome"), ("to", "much", "too", "much"), ("to", "many", "too", "many"),
    ("their", "is", "there", "is"), ("their", "are", "there", "are"), ("their", "was", "there", "was"), ("their", "were", "there", "were"),
    ("its", "a", "it's", "a"), ("its", "an", "it's", "an"), ("its", "not", "it's", "not"), ("its", "been", "it's", "been"), ("its", "going", "it's", "going"),
    ("its", "just", "it's", "just"), ("its", "so", "it's", "so"), ("its", "too", "it's", "too"), ("its", "all", "it's", "all"),
    ("its", "always", "it's", "always"), ("its", "never", "it's", "never"), ("its", "also", "it's", "also"),
    ("your", "going", "you're", "going"), ("your", "not", "you're", "not"),
    ("your", "always", "you're", "always"), ("your", "never", "you're", "never"), ("your", "so", "you're", "so"),
    ("your", "a", "you're", "a"), ("your", "an", "you're", "an"), ("your", "the", "you're", "the"), ("your", "still", "you're", "still"),
    ("lets", "go", "let's", "go"), ("lets", "see", "let's", "see"), ("lets", "try", "let's", "try"), ("lets", "get", "let's", "get"), ("lets", "do", "let's", "do"),
    ("lets", "be", "let's", "be"), ("lets", "not", "let's", "not"), ("lets", "just", "let's", "just"), ("lets", "start", "let's", "start"), ("lets", "talk", "let's", "talk"),
    ("who's", "book", "whose", "book"), ("who's", "car", "whose", "car"), ("who's", "house", "whose", "house"), ("who's", "idea", "whose", "idea"), ("who's", "turn", "whose", "turn"),
    ("less", "then", "less", "than"), ("more", "then", "more", "than"), ("better", "then", "better", "than"), ("worse", "then", "worse", "than"), ("rather", "then", "rather", "than"),
    ("bigger", "then", "bigger", "than"), ("smaller", "then", "smaller", "than"), ("faster", "then", "faster", "than"), ("slower", "then", "slower", "than"), ("higher", "then", "higher", "than"),
    ("lower", "then", "lower", "than"), ("larger", "then", "larger", "than"), ("older", "then", "older", "than"), ("younger", "then", "younger", "than"), ("stronger", "then", "stronger", "than"),
    ("greater", "then", "greater", "than"), ("taller", "then", "taller", "than"), ("longer", "then", "longer", "than"), ("shorter", "then", "shorter", "than"), ("harder", "then", "harder", "than"),
    ("easier", "then", "easier", "than"), ("darker", "then", "darker", "than"), ("brighter", "then", "brighter", "than"), ("louder", "then", "louder", "than"), ("colder", "then", "colder", "than"),
    ("other", "then", "other", "than"),
    ("he", "don't", "he", "doesn't"), ("she", "don't", "she", "doesn't"), ("it", "don't", "it", "doesn't"), ("he", "dont", "he", "doesn't"), ("she", "dont", "she", "doesn't"), ("it", "dont", "it", "doesn't"),
    ("you", "was", "you", "were"), ("we", "was", "we", "were"), ("they", "was", "they", "were"),
    ("there", "own", "their", "own"), ("there", "going", "they're", "going"), ("there", "not", "they're", "not"), ("their", "going", "they're", "going"), ("their", "not", "they're", "not"),
    ("there", "friends", "their", "friends"), ("there", "eyes", "their", "eyes"), ("there", "hands", "their", "hands"), ("there", "faces", "their", "faces"), ("there", "voices", "their", "voices"),
    ("each", "others", "each", "other's"), ("loose", "my", "lose", "my"), ("loose", "your", "lose", "your"), ("loose", "his", "lose", "his"), ("loose", "her", "lose", "her"),
    ("loose", "their", "lose", "their"), ("loose", "track", "lose", "track"), ("loose", "sight", "lose", "sight"),
];

/// True when the text before a word ends a clause, so a bare "lets" there is a contraction missing its apostrophe.
fn starts_clause(before: &str) -> bool {
    let t = before.trim_end();
    if t.is_empty() || t.ends_with(['.', '!', '?', ':', ';', ',', '"', '“', '—', '\n']) {
        return true;
    }
    matches!(t.rsplit(char::is_whitespace).next().unwrap_or("").to_lowercase().as_str(), "and" | "but" | "so" | "then" | "ok" | "okay" | "well" | "now" | "hey" | "yeah" | "oh")
}

/// Replace the two words ending at the word just typed when they match a known mix-up.
/// Returns (byte offset in `prefix` where the first word starts, replacement for both words).
fn phrase_fix(prefix: &str, word: &str, smart: bool) -> Option<(usize, String)> {
    let before = prefix.strip_suffix(' ')?;
    if before.ends_with(' ') {
        return None;
    }
    let start = before.rfind(|c: char| c.is_whitespace()).map(|i| i + 1).unwrap_or(0);
    let prev = &before[start..];
    let prev_clean = prev.trim_matches(|c: char| !(c.is_alphabetic() || c == '\'' || c == '’'));
    if prev_clean.len() != prev.len() || prev.is_empty() {
        return None; // punctuation or a quote hugs the word: leave it alone
    }
    let (lp, lw) = (prev.replace('’', "'").to_lowercase(), word.replace('’', "'").to_lowercase());
    if lp == "lets" && !starts_clause(&prefix[..start]) {
        return None; // "she lets go" is fine; "lets go" opening a clause means "let's go"
    }
    let &(_, _, np, nw) = PHRASES.iter().find(|(a, b, np, nw)| *a == lp && *b == lw && (np != a || nw != b))?;
    let fix = |new: &str| if smart { new.replace('\'', "’") } else { new.to_string() };
    Some((start, format!("{} {}", apply_case(prev, &fix(np)), apply_case(word, &fix(nw)))))
}

/// Called after each typed character with the text up to the caret.
pub fn live_fix(before: &str, o: &Opts, extra: &HashSet<String>) -> Option<Edit> {
    let last = before.chars().last()?;
    let head = &before[..before.len() - last.len_utf8()];
    let hl = u16len(head);
    let prev = head.chars().last();
    match last {
        '"' if o.smart_quotes => {
            return Some(Edit { from: hl, to: hl + 1, text: if opens(prev) { "“" } else { "”" }.into() });
        }
        '\'' if o.smart_quotes => {
            let text = if prev.is_some_and(char::is_alphanumeric) || !opens(prev) { "’" } else { "‘" };
            return Some(Edit { from: hl, to: hl + 1, text: text.into() });
        }
        '.' if o.ellipsis && head.ends_with("..") => {
            return Some(Edit { from: hl - 2, to: hl + 1, text: "…".into() });
        }
        '-' if o.dashes && head.ends_with('-') && !head.ends_with("--") => {
            return Some(Edit { from: hl - 1, to: hl + 1, text: "—".into() });
        }
        _ => {}
    }
    if !(last.is_whitespace() || ",.;:!?)".contains(last)) {
        return None;
    }
    let hc: Vec<char> = head.chars().collect();
    let mut s = hc.len();
    while s > 0 && (is_word_char(hc[s - 1]) || (matches!(hc[s - 1], '\'' | '’') && s < hc.len() && s > 1 && is_word_char(hc[s - 2]))) {
        s -= 1;
    }
    if s == hc.len() {
        if o.spacing && last == ' ' && head.ends_with(' ') && !head.trim().is_empty() {
            return Some(Edit { from: hl - 1, to: hl + 1, text: " ".into() });
        }
        if o.spacing && ",.:!?".contains(last) && head.ends_with(' ') && !head.trim_end().is_empty() && !head.ends_with('\n') {
            return Some(Edit { from: hl - 1, to: hl + 1, text: last.to_string() });
        }
        return None;
    }
    let word: String = hc[s..].iter().collect();
    let prefix: String = hc[..s].iter().collect();
    let fixed = fix_word(&word, &prefix, o, extra, last == ' ');
    if fixed != word {
        if o.grammar {
            if let Some((st, text)) = phrase_fix(&prefix, &fixed, o.smart_quotes) {
                return Some(Edit { from: u16len(&prefix[..st]), to: hl, text });
            }
        }
        return Some(Edit { from: u16len(&prefix), to: hl, text: fixed });
    }
    if o.grammar {
        if let Some(cut) = repeat_cut(&prefix, &word) {
            return Some(Edit { from: u16len(&prefix[..cut]), to: hl, text: String::new() });
        }
        if let Some((st, en, new)) = article_fix(&prefix, &word) {
            return Some(Edit { from: u16len(&prefix[..st]), to: u16len(&prefix[..en]), text: new });
        }
        if let Some((st, text)) = phrase_fix(&prefix, &word, o.smart_quotes) {
            return Some(Edit { from: u16len(&prefix[..st]), to: hl, text });
        }
    }
    None
}

fn protected(chars: &[char]) -> Vec<bool> {
    let mut p = vec![false; chars.len()];
    let mut i = 0;
    while i < chars.len() {
        if chars[i].is_whitespace() {
            i += 1;
            continue;
        }
        let s = i;
        while i < chars.len() && !chars[i].is_whitespace() {
            i += 1;
        }
        let tok: String = chars[s..i].iter().collect();
        if tok.contains(['/', '@', '=', '&', '#']) || tok.starts_with("www") || tok.contains("://") {
            p[s..i].iter_mut().for_each(|x| *x = true);
        }
    }
    p
}

/// Re-format a block of plain text. Run on each text node so inline styling survives.
pub fn format_text(input: &str, o: &Opts, extra: &HashSet<String>) -> String {
    let mut t = input.to_string();
    if o.ellipsis {
        t = t.replace(" . . .", "...").replace(". . .", "...");
        let mut out = String::new();
        let mut dots = 0;
        for c in t.chars().chain(std::iter::once('\0')) {
            if c == '.' {
                dots += 1;
                continue;
            }
            match dots {
                0 => {}
                1 | 2 => out.push_str(&".".repeat(dots)),
                _ => out.push('…'),
            }
            dots = 0;
            if c != '\0' {
                out.push(c);
            }
        }
        t = out;
    }
    if o.dashes {
        for from in [" -- ", "--", " - ", " – ", " — ", " –- "] {
            t = t.replace(from, "—");
        }
    }
    let chars: Vec<char> = t.chars().collect();
    let prot = protected(&chars);
    let mut out: Vec<char> = Vec::with_capacity(chars.len() + 8);
    for (i, &c) in chars.iter().enumerate() {
        let prev = out.last().copied();
        let next = chars.get(i + 1).copied();
        if prot[i] {
            out.push(c);
            continue;
        }
        match c {
            '"' if o.smart_quotes => out.push(if opens(prev) { '“' } else { '”' }),
            '\'' if o.smart_quotes => {
                let alpha_before = prev.is_some_and(char::is_alphanumeric);
                out.push(if alpha_before || !opens(prev) || !next.is_some_and(char::is_alphabetic) { '’' } else { '‘' })
            }
            ' ' if o.spacing && prev == Some(' ') && out.iter().any(|c| *c != ' ') => {}
            ' ' if o.spacing && next.is_some_and(|n| ",;:!?.)”…".contains(n)) && !(next == Some('.') && chars.get(i + 2) == Some(&'.')) && prev.is_some_and(|p| !p.is_whitespace()) => {}
            ',' | ';' | ':' | '!' | '?' if o.spacing => {
                out.push(c);
                if prev.is_some_and(char::is_alphabetic) && next.is_some_and(char::is_alphabetic) && !prot.get(i + 1).copied().unwrap_or(false) {
                    out.push(' ');
                }
            }
            '.' if o.spacing => {
                out.push(c);
                let tok_has_dot = {
                    let start = out.iter().rposition(|x| x.is_whitespace()).map(|p| p + 1).unwrap_or(0);
                    out[start..out.len() - 1].contains(&'.')
                };
                let word_len = out.iter().rev().skip(1).take_while(|x| x.is_alphabetic()).count();
                if prev.is_some_and(char::is_lowercase) && next.is_some_and(char::is_uppercase) && !tok_has_dot && word_len >= 2 {
                    out.push(' ');
                }
            }
            _ => out.push(c),
        }
    }
    // Word pass: typos, "I", sentence capitals.
    let chars = out;
    let mut res = String::with_capacity(chars.len());
    let mut i = 0;
    while i < chars.len() {
        if is_word_char(chars[i]) {
            let s = i;
            while i < chars.len() && (is_word_char(chars[i]) || (matches!(chars[i], '\'' | '’') && i + 1 < chars.len() && is_word_char(chars[i + 1]))) {
                i += 1;
            }
            let word: String = chars[s..i].iter().collect();
            let in_prot = chars[s..i].iter().any(|c| matches!(c, '/' | '@')) || (s > 0 && matches!(chars[s - 1], '/' | '@' | '#' | '_' | '.') && s > 1 && chars[s - 2].is_alphanumeric());
            let fixed = if in_prot { word } else { fix_word(&word, &res, o, extra, true) };
            if o.grammar && !in_prot {
                if let Some(cut) = repeat_cut(&res, &fixed) {
                    res.truncate(cut);
                    continue;
                }
                if let Some((st, en, new)) = article_fix(&res, &fixed) {
                    res.replace_range(st..en, &new);
                }
            }
            res.push_str(&fixed);
        } else {
            res.push(chars[i]);
            i += 1;
        }
    }
    let res = res.trim_end_matches(' ').to_string();
    if o.grammar && o.smart_quotes { dialogue_tags(&res) } else { res }
}

const SPEECH_VERBS: &[&str] = &[
    "said", "asked", "replied", "whispered", "muttered", "murmured", "shouted", "yelled", "called", "answered", "added", "continued", "explained",
    "snapped", "sighed", "laughed", "growled", "hissed", "admitted", "suggested", "offered", "warned", "insisted", "demanded", "cried", "breathed",
];

/// Fiction punctuation: a closing quote that ends with a full stop but is followed by a speech tag takes a comma instead
/// ("Go." she said -> "Go," she said). Only lowercase pronoun tags are touched, since a name could start a new sentence.
pub fn dialogue_tags(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '.' && i + 2 < chars.len() && matches!(chars[i + 1], '”' | '"') && chars[i + 2] == ' ' && !(i > 0 && chars[i - 1] == '.') {
            let rest: String = chars[i + 3..].iter().take(24).collect();
            let mut it = rest.split(|c: char| !c.is_alphabetic());
            let (a, b) = (it.next().unwrap_or(""), it.next().unwrap_or(""));
            if matches!(a, "he" | "she" | "they" | "i" | "we" | "it") && SPEECH_VERBS.contains(&b) {
                out.push(',');
                i += 1;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}
