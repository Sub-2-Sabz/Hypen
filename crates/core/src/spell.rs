//! Spell checking and suggestions over an embedded 166k word list.
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

const RAW: &str = include_str!("../data/words.txt");
const ALPHA: &str = "abcdefghijklmnopqrstuvwxyz'";

/// Common slips, fixed without asking. Keys are lowercase.
const TYPOS: &[(&str, &str)] = &[
    ("teh", "the"), ("hte", "the"), ("taht", "that"), ("adn", "and"), ("nad", "and"), ("waht", "what"), ("wiht", "with"),
    ("jsut", "just"), ("yuo", "you"), ("youre", "you're"), ("theyre", "they're"), ("thier", "their"), ("im", "I'm"),
    ("ive", "I've"), ("dont", "don't"), ("cant", "can't"), ("wont", "won't"), ("didnt", "didn't"), ("doesnt", "doesn't"),
    ("isnt", "isn't"), ("wasnt", "wasn't"), ("werent", "weren't"), ("arent", "aren't"), ("couldnt", "couldn't"),
    ("wouldnt", "wouldn't"), ("shouldnt", "shouldn't"), ("havent", "haven't"), ("hasnt", "hasn't"), ("hadnt", "hadn't"),
    ("thats", "that's"), ("whats", "what's"), ("theres", "there's"), ("recieve", "receive"), ("recieved", "received"),
    ("definately", "definitely"), ("definatly", "definitely"), ("seperate", "separate"), ("occured", "occurred"),
    ("occurence", "occurrence"), ("untill", "until"), ("wich", "which"), ("alot", "a lot"), ("becuase", "because"),
    ("becasue", "because"), ("beleive", "believe"), ("freind", "friend"), ("wierd", "weird"), ("tommorow", "tomorrow"),
    ("tomorow", "tomorrow"), ("accross", "across"), ("existance", "existence"), ("goverment", "government"),
    ("enviroment", "environment"), ("embarass", "embarrass"), ("neccessary", "necessary"), ("necesary", "necessary"),
    ("noticable", "noticeable"), ("publically", "publicly"), ("rythm", "rhythm"), ("sieze", "seize"),
    ("succesful", "successful"), ("sucessful", "successful"), ("truely", "truly"), ("wether", "whether"),
    ("thru", "through"), ("thoguht", "thought"), ("thougth", "thought"), ("shoudl", "should"), ("woudl", "would"),
    ("coudl", "could"), ("aswell", "as well"), ("incase", "in case"), ("infront", "in front"), ("eachother", "each other"),
    ("alright", "all right"), ("ofcourse", "of course"), ("abit", "a bit"), ("noone", "no one"), ("tho", "though"),
    ("peice", "piece"), ("beautifull", "beautiful"), ("begining", "beginning"), ("calender", "calendar"),
    ("camoflage", "camouflage"), ("catagory", "category"), ("cemetary", "cemetery"), ("collegue", "colleague"),
    ("comming", "coming"), ("committment", "commitment"), ("concious", "conscious"), ("dissapear", "disappear"),
    ("dissapoint", "disappoint"), ("doesn;t", "doesn't"), ("embarassed", "embarrassed"), ("excersize", "exercise"),
    ("explaination", "explanation"), ("foriegn", "foreign"), ("fourty", "forty"), ("gaurd", "guard"),
    ("grammer", "grammar"), ("harrass", "harass"), ("humourous", "humorous"), ("immediatly", "immediately"),
    ("independant", "independent"), ("knowlege", "knowledge"), ("liason", "liaison"), ("maintenence", "maintenance"),
    ("millenium", "millennium"), ("mispell", "misspell"), ("neice", "niece"), ("occassion", "occasion"),
    ("persistant", "persistent"), ("posession", "possession"), ("prefered", "preferred"), ("priviledge", "privilege"),
    ("reccomend", "recommend"), ("refered", "referred"), ("relevent", "relevant"), ("resistence", "resistance"),
    ("responsability", "responsibility"), ("sargent", "sergeant"), ("sentance", "sentence"), ("supercede", "supersede"),
    ("suprise", "surprise"), ("tounge", "tongue"), ("tyrany", "tyranny"), ("vaccuum", "vacuum"), ("wensday", "Wednesday"),
    ("whereever", "wherever"), ("writting", "writing"), ("yeild", "yield"), ("youself", "yourself"),
];

const ROWS: [&str; 3] = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

fn dict() -> &'static HashMap<String, u8> {
    static D: OnceLock<HashMap<String, u8>> = OnceLock::new();
    D.get_or_init(|| {
        let mut map: HashMap<String, u8> = HashMap::with_capacity(RAW.len() / 9);
        for line in RAW.lines() {
            let (w, rank) = match line.as_bytes().last() {
                Some(b'*') => (&line[..line.len() - 1], 2),
                Some(b'!') => (&line[..line.len() - 1], 0),
                _ => (line, 1),
            };
            let e = map.entry(w.to_lowercase()).or_insert(rank);
            *e = (*e).max(rank);
        }
        map
    })
}

fn typos() -> &'static HashMap<&'static str, &'static str> {
    static T: OnceLock<HashMap<&str, &str>> = OnceLock::new();
    T.get_or_init(|| TYPOS.iter().copied().collect())
}

pub fn norm(w: &str) -> String {
    w.to_lowercase().replace('’', "'")
}

pub fn typo_fix(word_lower: &str) -> Option<&'static str> {
    typos().get(word_lower).copied()
}

pub fn is_word_char(c: char) -> bool {
    c.is_alphabetic()
}

/// Words as (start, end) char indexes; apostrophes count only inside a word.
pub fn tokenize(chars: &[char]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if is_word_char(chars[i]) {
            let s = i;
            while i < chars.len()
                && (is_word_char(chars[i]) || (matches!(chars[i], '\'' | '’') && i + 1 < chars.len() && is_word_char(chars[i + 1])))
            {
                i += 1;
            }
            out.push((s, i));
        } else {
            i += 1;
        }
    }
    out
}

pub fn known(word: &str, extra: &HashSet<String>) -> bool {
    let w = norm(word);
    dict().contains_key(&w) || extra.contains(&w)
}

fn adjacent(a: char, b: char) -> bool {
    let find = |c: char| ROWS.iter().enumerate().find_map(|(r, row)| row.find(c).map(|x| (r as i32, x as i32)));
    match (find(a), find(b)) {
        (Some((r1, c1)), Some((r2, c2))) => (r1 - r2).abs() <= 1 && (c1 - c2).abs() <= 1,
        _ => false,
    }
}

fn edits1(w: &str) -> Vec<String> {
    let c: Vec<char> = w.chars().collect();
    let n = c.len();
    let mut out = Vec::with_capacity(54 * n + 27);
    let join = |a: &[char], mid: &[char], b: &[char]| -> String { a.iter().chain(mid).chain(b).collect() };
    for i in 0..n {
        out.push(join(&c[..i], &[], &c[i + 1..]));
    }
    for i in 0..n.saturating_sub(1) {
        out.push(join(&c[..i], &[c[i + 1], c[i]], &c[i + 2..]));
    }
    for i in 0..n {
        for a in ALPHA.chars() {
            if a != c[i] {
                out.push(join(&c[..i], &[a], &c[i + 1..]));
            }
        }
    }
    for i in 0..=n {
        for a in ALPHA.chars() {
            out.push(join(&c[..i], &[a], &c[i..]));
        }
    }
    out
}

fn is_swap(a: &str, b: &str) -> bool {
    let (x, y): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    x.len() == y.len() && (0..x.len().saturating_sub(1)).any(|i| x[i] != y[i] && x[i] == y[i + 1] && x[i + 1] == y[i] && x[..i] == y[..i] && x[i + 2..] == y[i + 2..])
}

pub fn apply_case(orig: &str, sug: &str) -> String {
    let letters: Vec<char> = orig.chars().filter(|c| c.is_alphabetic()).collect();
    if letters.len() > 1 && letters.iter().all(|c| c.is_uppercase()) {
        return sug.to_uppercase();
    }
    if orig.chars().next().is_some_and(char::is_uppercase) {
        let mut it = sug.chars();
        return it.next().map(|f| f.to_uppercase().collect::<String>() + it.as_str()).unwrap_or_default();
    }
    sug.to_string()
}

/// Ranked candidates as (score, word); lower score is better.
fn candidates(word: &str, extra: &HashSet<String>) -> Vec<(i32, String)> {
    let w = norm(word);
    let d = dict();
    let first = w.chars().next();
    let mut found: HashMap<String, i32> = HashMap::new();
    let offer = |cand: &str, dist: i32, found: &mut HashMap<String, i32>| {
        let Some(&rank) = d.get(cand) else {
            if extra.contains(cand) {
                found.entry(cand.to_string()).or_insert(dist * 10 - 8);
            }
            return;
        };
        if rank == 0 {
            return;
        }
        let mut s = dist * 10 - rank as i32 * 3;
        if cand.chars().next() == first {
            s -= 2;
        }
        if cand.chars().last() == w.chars().last() {
            s -= 3;
        }
        if cand.chars().count() > w.chars().count() {
            s -= 1;
        }
        if dist == 1 {
            if is_swap(&w, cand) {
                s -= 4;
            }
            if cand.contains('\'') && !w.contains('\'') && cand.replace('\'', "") == w {
                s -= 5;
            }
            let (a, b): (Vec<char>, Vec<char>) = (w.chars().collect(), cand.chars().collect());
            if a.len() == b.len() && a.iter().zip(&b).filter(|(x, y)| x != y).all(|(x, y)| adjacent(*x, *y)) {
                s -= 1;
            }
        }
        let e = found.entry(cand.to_string()).or_insert(s);
        *e = (*e).min(s);
    };
    let e1 = edits1(&w);
    for c in &e1 {
        offer(c, 1, &mut found);
    }
    if found.is_empty() && w.chars().count() >= 4 {
        let mut seen: HashSet<String> = HashSet::new();
        for c in e1.iter().take(600) {
            for c2 in edits1(c) {
                if seen.insert(c2.clone()) {
                    offer(&c2, 2, &mut found);
                }
            }
        }
    }
    // "alot" -> "a lot"
    let chars: Vec<char> = w.chars().collect();
    for i in 1..chars.len() {
        let (l, r): (String, String) = (chars[..i].iter().collect(), chars[i..].iter().collect());
        let ok = |p: &str| (p.chars().count() >= 2 || p == "a" || p == "i") && d.get(p).is_some_and(|&r| r > 0);
        if ok(&l) && ok(&r) {
            found.entry(format!("{l} {r}")).or_insert(14);
        }
    }
    let mut v: Vec<(i32, String)> = found.into_iter().map(|(w, s)| (s, w)).collect();
    v.sort();
    v
}

pub fn suggest(word: &str, extra: &HashSet<String>, limit: usize) -> Vec<String> {
    let w = norm(word);
    let mut out: Vec<String> = Vec::new();
    if let Some(t) = typo_fix(&w) {
        out.push(apply_case(word, t));
    }
    for (_, c) in candidates(word, extra) {
        let c = apply_case(word, &c);
        if !out.contains(&c) {
            out.push(c);
        }
        if out.len() >= limit {
            break;
        }
    }
    out.truncate(limit);
    out
}

/// A correction safe to apply silently while typing.
pub fn safe_fix(word: &str, extra: &HashSet<String>, aggressive: bool) -> Option<String> {
    let w = norm(word);
    if let Some(t) = typo_fix(&w) {
        return Some(apply_case(word, t));
    }
    if w.chars().count() < 4 || known(&w, extra) || w.chars().any(|c| c.is_uppercase()) && word.chars().skip(1).any(char::is_uppercase) {
        return None;
    }
    let cands = candidates(word, extra);
    let (best_score, best) = cands.first()?;
    if best.contains(' ') {
        return None;
    }
    let second = cands.get(1).map(|c| c.0);
    let clear_win = second.is_none_or(|s| s - best_score >= 4);
    let simple = is_swap(&w, best) || (best.contains('\'') && best.replace('\'', "") == w);
    ((simple && clear_win) || (aggressive && *best_score <= 2 && clear_win)).then(|| apply_case(word, best))
}

pub struct Miss {
    pub start: usize,
    pub end: usize,
    pub word: String,
    pub suggestions: Vec<String>,
}

/// Misspellings with UTF-16 offsets (what JavaScript uses).
pub fn check(text: &str, extra: &HashSet<String>) -> Vec<Miss> {
    let chars: Vec<char> = text.chars().collect();
    let mut u16_at = Vec::with_capacity(chars.len() + 1);
    let mut acc = 0;
    for c in &chars {
        u16_at.push(acc);
        acc += c.len_utf16();
    }
    u16_at.push(acc);
    let mut out = Vec::new();
    let mut seen: HashMap<String, Vec<String>> = HashMap::new();
    for (s, e) in tokenize(&chars) {
        let w: String = chars[s..e].iter().collect();
        let skip_url = chars.get(e).is_some_and(|c| matches!(c, '/' | '@' | '.')) && chars.get(e + 1).is_some_and(|c| c.is_alphanumeric())
            || s > 0 && matches!(chars[s - 1], '/' | '@' | '#' | '_');
        // Capitalised words are usually names in fiction; only the typo table applies.
        let cap = chars[s].is_uppercase();
        let lw = norm(&w);
        let wrong = if cap && w.chars().count() > 1 { typo_fix(&lw).is_some() } else { !known(&w, extra) && w.chars().count() > 1 };
        if !wrong || skip_url || (w.chars().count() > 1 && w.chars().all(|c| c.is_uppercase())) {
            continue;
        }
        let sug = seen.entry(lw).or_insert_with(|| suggest(&w, extra, 5)).clone();
        out.push(Miss { start: u16_at[s], end: u16_at[e], word: w, suggestions: sug });
    }
    out
}
