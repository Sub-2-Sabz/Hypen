//! Word-level autocorrect. Pure functions, no I/O, so it is fast enough to run
//! on every word boundary while typing.

use std::{collections::HashMap, sync::LazyLock};

const TABLE: &[(&str, &str)] = &[
    ("teh","the"),("hte","the"),("adn","and"),("nad","and"),("taht","that"),("thsi","this"),("tihs","this"),
    ("waht","what"),("whta","what"),("jsut","just"),("ahve","have"),("hvae","have"),("woudl","would"),
    ("coudl","could"),("shoudl","should"),("wich","which"),("wih","with"),("abbout","about"),("abotu","about"),
    ("agian","again"),("alwasy","always"),("arround","around"),("yuo","you"),("yoru","your"),("knwo","know"),
    ("thikn","think"),("recieve","receive"),("recieved","received"),("adress","address"),("occured","occurred"),
    ("occurence","occurrence"),("seperate","separate"),("definately","definitely"),("definatly","definitely"),
    ("wierd","weird"),("untill","until"),("becuase","because"),("beacuse","because"),("becasue","because"),
    ("beleive","believe"),("belive","believe"),("thier","their"),("freind","friend"),("truely","truly"),
    ("tommorow","tomorrow"),("tomorow","tomorrow"),("accomodate","accommodate"),("acheive","achieve"),
    ("agressive","aggressive"),("alot","a lot"),("apparant","apparent"),("arguement","argument"),
    ("anwser","answer"),("begining","beginning"),("bizzare","bizarre"),("buisness","business"),
    ("calender","calendar"),("catagory","category"),("cemetary","cemetery"),("changeing","changing"),
    ("cheif","chief"),("choosen","chosen"),("collegue","colleague"),("comming","coming"),
    ("commitment","commitment"),("committment","commitment"),("completly","completely"),("concious","conscious"),
    ("curiousity","curiosity"),("decieve","deceive"),("desparate","desperate"),("diffrent","different"),
    ("dilema","dilemma"),("dissapear","disappear"),("dissapoint","disappoint"),("eigth","eighth"),
    ("embarass","embarrass"),("enought","enough"),("enviroment","environment"),("excercise","exercise"),
    ("existance","existence"),("familar","familiar"),("finaly","finally"),("firey","fiery"),
    ("foriegn","foreign"),("fourty","forty"),("goverment","government"),("gratefull","grateful"),
    ("guarentee","guarantee"),("gaurd","guard"),("happend","happened"),("harrass","harass"),
    ("heigth","height"),("humerous","humorous"),("hygeine","hygiene"),("ignorence","ignorance"),
    ("imaginery","imaginary"),("immediatly","immediately"),("independant","independent"),
    ("intresting","interesting"),("interupt","interrupt"),("knowlege","knowledge"),("lenght","length"),
    ("liason","liaison"),("libary","library"),("maintainance","maintenance"),("millenium","millennium"),
    ("mischevious","mischievous"),("mispell","misspell"),("neccessary","necessary"),("necesary","necessary"),
    ("noticable","noticeable"),("occassion","occasion"),("ocasion","occasion"),("paralel","parallel"),
    ("peice","piece"),("pernament","permanent"),("persistant","persistent"),("plesant","pleasant"),
    ("posession","possession"),("prefered","preferred"),("priviledge","privilege"),("probly","probably"),
    ("pronounciation","pronunciation"),("publically","publicly"),("quesion","question"),
    ("questionaire","questionnaire"),("realy","really"),("reciept","receipt"),("reccomend","recommend"),
    ("recomend","recommend"),("refered","referred"),("relevent","relevant"),("religous","religious"),
    ("remeber","remember"),("resistence","resistance"),("rediculous","ridiculous"),("resturant","restaurant"),
    ("rythm","rhythm"),("sentance","sentence"),("sieze","seize"),("similer","similar"),("sincerly","sincerely"),
    ("speach","speech"),("stregnth","strength"),("strenght","strength"),("succesful","successful"),
    ("supercede","supersede"),("suprise","surprise"),("tendancy","tendency"),("threshhold","threshold"),
    ("tounge","tongue"),("truthfull","truthful"),("unforseen","unforeseen"),("unfortunatly","unfortunately"),
    ("usally","usually"),("vaccum","vacuum"),("vegtable","vegetable"),("vengance","vengeance"),
    ("visable","visible"),("wendsday","Wednesday"),("wensday","Wednesday"),("whereever","wherever"),
    ("writting","writing"),("writen","written"),("yeild","yield"),("yesturday","yesterday"),
    ("aswell","as well"),("atleast","at least"),("infact","in fact"),("eachother","each other"),
    ("noone","no one"),("temperture","temperature"),("thourough","thorough"),
    // contractions
    ("dont","don't"),("cant","can't"),("wont","won't"),("isnt","isn't"),("arent","aren't"),("wasnt","wasn't"),
    ("werent","weren't"),("hasnt","hasn't"),("havent","haven't"),("hadnt","hadn't"),("doesnt","doesn't"),
    ("didnt","didn't"),("couldnt","couldn't"),("shouldnt","shouldn't"),("wouldnt","wouldn't"),
    ("im","I'm"),("ive","I've"),("youre","you're"),("youve","you've"),("youll","you'll"),
    ("theyre","they're"),("theyve","they've"),("theyll","they'll"),("weve","we've"),
    ("thats","that's"),("whats","what's"),("theres","there's"),("heres","here's"),("i","I"),
];

static TYPOS: LazyLock<HashMap<&'static str, &'static str>> =
    LazyLock::new(|| TABLE.iter().copied().collect());

const ABBR: &[&str] = &["mr", "mrs", "ms", "dr", "st", "vs", "etc", "prof", "sr", "jr", "e.g", "i.e", "no"];

fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

fn match_case(orig: &str, rep: &str) -> String {
    let letters = orig.chars().filter(|c| c.is_alphabetic()).count();
    if letters > 1 && orig.chars().all(|c| !c.is_lowercase()) {
        rep.to_uppercase()
    } else if orig.chars().next().is_some_and(|c| c.is_uppercase()) {
        capitalize(rep)
    } else {
        rep.to_string()
    }
}

/// `before` is the block text in front of the word. Closing quotes after
/// terminal punctuation are treated as a dialogue tag ("Stop." he said) and
/// do not trigger capitalisation, which is what fiction wants most of the time.
fn sentence_start(before: &str) -> bool {
    if before.trim().is_empty() {
        return true;
    }
    if let Some(last) = before.chars().last() {
        if "\"“‘(".contains(last) {
            let cut = &before[..before.len() - last.len_utf8()];
            return sentence_start(cut);
        }
    }
    let t = before.trim_end();
    let Some(last) = t.chars().last() else { return true };
    if "!?…".contains(last) {
        return true;
    }
    if last == '.' {
        let stem = t.trim_end_matches('.');
        let tok = stem
            .rsplit(|c: char| c.is_whitespace())
            .next()
            .unwrap_or("")
            .to_lowercase();
        let tok = tok.trim_matches(|c: char| !c.is_alphanumeric() && c != '.');
        return !ABBR.contains(&tok);
    }
    false
}

pub fn fix_word(word: &str, before: &str, caps: bool, extra: &HashMap<String, String>) -> Option<String> {
    let lower = word.to_lowercase();
    let mut out = if let Some(r) = extra.get(&lower) {
        match_case(word, r)
    } else if let Some(r) = TYPOS.get(lower.as_str()) {
        // keep "i" family handled: only a bare lowercase "i" becomes "I"
        if lower == "i" && word != "i" {
            word.to_string()
        } else {
            match_case(word, r)
        }
    } else if lower.starts_with("i'") || lower.starts_with("i’") {
        capitalize(word)
    } else {
        word.to_string()
    };

    // accidental caps lock on the first letter: "THe" -> "The"
    let cs: Vec<char> = out.chars().collect();
    if cs.len() >= 3 && cs[0].is_uppercase() && cs[1].is_uppercase() && cs[2..].iter().all(|c| c.is_lowercase()) {
        out = cs[0].to_string() + &cs[1..].iter().collect::<String>().to_lowercase();
    }

    if caps && out.chars().next().is_some_and(|c| c.is_lowercase()) && sentence_start(before) {
        out = capitalize(&out);
    }
    if out != word { Some(out) } else { None }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn f(w: &str, b: &str) -> Option<String> {
        fix_word(w, b, true, &HashMap::new())
    }
    #[test]
    fn basics() {
        assert_eq!(f("teh", "Hello "), Some("the".into()));
        assert_eq!(f("Teh", "Hello "), Some("The".into()));
        assert_eq!(f("dont", "I "), Some("don't".into()));
        assert_eq!(f("i", "Then "), Some("I".into()));
        assert_eq!(f("THe", "Then "), Some("The".into()));
        assert_eq!(f("alot", "a "), Some("a lot".into()));
    }
    #[test]
    fn caps() {
        assert_eq!(f("he", ""), Some("He".into()));
        assert_eq!(f("he", "It ended. "), Some("He".into()));
        assert_eq!(f("he", "\"Stop,\" "), None);
        assert_eq!(f("he", "\"Stop.\" "), None); // dialogue tag
        assert_eq!(f("he", "Said Mr. "), None);
        assert_eq!(f("hello", "She said, \""), None);
        assert_eq!(f("hello", "It ended. \""), Some("Hello".into()));
    }
    #[test]
    fn untouched() {
        assert_eq!(f("The", "x, "), None);
    }
}
