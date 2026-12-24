//! Writing-style profile: tense, point of view, dialect and rhythm, measured from the manuscript.
//! The AI is told these as facts so it never "forgets" the book is in past tense or first person.
use crate::json::Json;

/// Pull out *italic* spans (direct thoughts). Returns the text with them blanked, and the spans themselves.
/// A lone `*` ("* * *", "***", footnote marks) is never an italic marker.
pub fn strip_thoughts(text: &str) -> (String, Vec<String>) {
    let c: Vec<char> = text.chars().collect();
    let (mut out, mut spans) = (String::with_capacity(text.len()), Vec::new());
    let mut i = 0;
    while i < c.len() {
        let opens = c[i] == '*'
            && c.get(i + 1).is_some_and(|n| !n.is_whitespace() && *n != '*')
            && (i == 0 || !c[i - 1].is_alphanumeric() && c[i - 1] != '*');
        if opens {
            // find the closing marker on the same line
            let mut j = i + 1;
            let mut close = None;
            while j < c.len() && c[j] != '\n' {
                if c[j] == '*' && !c[j - 1].is_whitespace() && !c.get(j + 1).is_some_and(|n| n.is_alphanumeric() || *n == '*') {
                    close = Some(j);
                    break;
                }
                j += 1;
            }
            if let Some(j) = close {
                spans.push(c[i + 1..j].iter().collect());
                out.push(' ');
                i = j + 1;
                continue;
            }
        }
        out.push(c[i]);
        i += 1;
    }
    (out, spans)
}

fn first_person(span: &str) -> bool {
    words(span).any(|w| matches!(w.as_str(), "i" | "i'm" | "i've" | "i'll" | "i'd" | "me" | "my" | "mine" | "myself" | "we" | "our" | "us"))
}

/// Split narration from dialogue so tense and person are judged on narration only.
/// Straight quotes toggle; curly quotes open/close explicitly.
fn strip_dialogue(text: &str) -> (String, usize, usize) {
    let mut narr = String::with_capacity(text.len());
    let mut inside = false;
    let (mut spoken, mut total) = (0usize, 0usize);
    for c in text.chars() {
        let toggled = match c {
            '"' => { inside = !inside; true }
            '\u{201C}' => { inside = true; true }
            '\u{201D}' => { inside = false; true }
            _ => false,
        };
        if toggled { continue; }
        if !c.is_whitespace() { total += 1; if inside { spoken += 1; } }
        if inside { narr.push(' '); } else { narr.push(c); }
    }
    (narr, spoken, total)
}

const PAST: &[&str] = &["was", "were", "had", "did", "said", "went", "came", "saw", "took", "made", "knew", "thought", "felt", "looked", "turned", "walked", "stood", "sat", "ran", "found", "told", "asked", "replied", "began", "held", "heard", "kept", "left", "gave", "got", "stepped", "opened", "closed", "smiled", "nodded", "shrugged", "whispered", "grabbed", "pulled", "pushed", "watched", "waited", "wanted", "needed", "tried", "seemed", "became", "fell", "broke", "met", "spoke", "wrote", "stopped"];
const PRESENT: &[&str] = &["is", "are", "has", "does", "says", "goes", "comes", "sees", "takes", "makes", "knows", "thinks", "feels", "looks", "turns", "walks", "stands", "sits", "runs", "finds", "tells", "asks", "replies", "begins", "holds", "hears", "keeps", "leaves", "gives", "gets", "steps", "opens", "closes", "smiles", "nods", "shrugs", "whispers", "grabs", "pulls", "pushes", "watches", "waits", "wants", "needs", "tries", "seems", "becomes", "falls", "breaks", "meets", "speaks", "writes", "stops"];

fn words(s: &str) -> impl Iterator<Item = String> + '_ {
    s.split(|c: char| !(c.is_alphabetic() || c == '\'' || c == '\u{2019}')).filter(|w| !w.is_empty()).map(|w| w.to_lowercase())
}

const UK: &[&str] = &["colour", "favour", "honour", "neighbour", "grey", "realise", "organise", "recognise", "centre", "theatre", "metre", "travelled", "defence", "mum", "whilst", "learnt", "spelt", "cosy", "armour", "harbour", "humour", "labour"];
const US: &[&str] = &["color", "favor", "honor", "neighbor", "gray", "realize", "organize", "recognize", "center", "theater", "meter", "traveled", "defense", "mom", "cozy", "armor", "harbor", "humor", "labor"];

/// Profile of one or more texts. Returns JSON:
/// {tense, pov, dialect, dialogue_pct, avg_sentence, words, confidence}
pub fn profile(texts: &[&str]) -> Json {
    let joined_raw = texts.join("\n");
    let (joined, spans) = strip_thoughts(&joined_raw);
    let thoughts = spans.iter().filter(|t| first_person(t)).count();
    let (narr, spoken, total) = strip_dialogue(&joined);
    let (mut past, mut present) = (0usize, 0usize);
    let (mut first, mut second, mut third) = (0usize, 0usize, 0usize);
    let (mut uk, mut us) = (0usize, 0usize);
    let mut count = 0usize;
    for w in words(&narr) {
        count += 1;
        if PAST.contains(&w.as_str()) || (w.len() > 4 && w.ends_with("ed")) { past += 1; }
        if PRESENT.contains(&w.as_str()) { present += 1; }
        match w.as_str() {
            "i" | "me" | "my" | "mine" | "myself" | "we" | "our" | "us" | "i'd" | "i'm" | "i've" | "i'll" => first += 1,
            "you" | "your" | "yours" | "yourself" => second += 1,
            "he" | "she" | "they" | "him" | "her" | "his" | "hers" | "them" | "their" | "he'd" | "she'd" | "he's" | "she's" => third += 1,
            _ => {}
        }
        if UK.contains(&w.as_str()) { uk += 1; }
        if US.contains(&w.as_str()) { us += 1; }
    }
    let tense = if past + present < 8 { "unknown" } else if past as f64 > present as f64 * 2.0 { "past" } else if present as f64 > past as f64 * 2.0 { "present" } else { "mixed" };
    let pov = if first + second + third < 6 { "unknown" } else if first >= second.max(third) && first as f64 >= third as f64 * 0.6 { "first" } else if second > third && second > first { "second" } else { "third" };
    let dialect = if uk > us && uk >= 2 { "uk" } else if us > 0 || uk == 0 { "us" } else { "uk" };
    let sentences = joined.split(|c| c == '.' || c == '!' || c == '?').filter(|s| s.split_whitespace().count() > 0).count().max(1);
    let wc = joined_raw.split_whitespace().count();
    let confidence = if count < 120 { "low" } else if count < 600 { "medium" } else { "high" };
    Json::obj([
        ("tense", Json::str(tense)),
        ("pov", Json::str(pov)),
        ("dialect", Json::str(dialect)),
        ("dialogue_pct", Json::Num(if total == 0 { 0.0 } else { (spoken as f64 * 100.0 / total as f64).round() })),
        ("avg_sentence", Json::Num((wc as f64 / sentences as f64).round())),
        ("words", Json::Num(wc as f64)),
        ("thoughts", Json::Num(thoughts as f64)),
        ("confidence", Json::str(confidence)),
    ])
}
