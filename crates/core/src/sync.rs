//! Paragraph-level three-way merge for live collaboration.
use crate::json::Json;
use std::collections::{HashMap, HashSet};

#[derive(Clone, Debug, PartialEq)]
pub struct Para {
    pub id: String,
    pub html: String,
    pub ts: u64,
    pub by: String,
}

impl Para {
    pub fn to_json(&self) -> Json {
        Json::obj([("id", Json::str(self.id.clone())), ("h", Json::str(self.html.clone())), ("ts", Json::Num(self.ts as f64)), ("by", Json::str(self.by.clone()))])
    }
    pub fn from_json(j: &Json) -> Para {
        Para { id: j.get("id").as_str().to_string(), html: j.get("h").as_str().to_string(), ts: j.get("ts").as_f64() as u64, by: j.get("by").as_str().to_string() }
    }
}

pub fn list_from_json(j: &Json) -> Vec<Para> {
    j.as_arr().iter().map(Para::from_json).filter(|p| !p.id.is_empty()).collect()
}

pub fn list_to_json(v: &[Para]) -> Json {
    Json::Arr(v.iter().map(Para::to_json).collect())
}

fn newer<'a>(a: &'a Para, b: &'a Para) -> &'a Para {
    if (a.ts, &a.by) >= (b.ts, &b.by) {
        a
    } else {
        b
    }
}

/// Merge two edits of one string against their base when the edits don't overlap.
fn merge_text(base: &str, a: &str, b: &str) -> Option<String> {
    let (bc, ac, tc): (Vec<char>, Vec<char>, Vec<char>) = (base.chars().collect(), a.chars().collect(), b.chars().collect());
    let region = |x: &[char]| {
        let mut pre = 0;
        while pre < bc.len() && pre < x.len() && bc[pre] == x[pre] {
            pre += 1;
        }
        let mut suf = 0;
        while suf < bc.len() - pre && suf < x.len() - pre && bc[bc.len() - 1 - suf] == x[x.len() - 1 - suf] {
            suf += 1;
        }
        (pre, bc.len() - suf, x[pre..x.len() - suf].to_vec())
    };
    let (mut r1, mut r2) = (region(&ac), region(&tc));
    if r1.0 > r2.0 {
        std::mem::swap(&mut r1, &mut r2);
    }
    // r1 starts first; it must end before r2 starts, and two inserts at one point conflict.
    if r1.1 > r2.0 || (r1.0 == r2.0) {
        return None;
    }
    let mut out: Vec<char> = bc[..r1.0].to_vec();
    out.extend(&r1.2);
    out.extend(&bc[r1.1..r2.0]);
    out.extend(&r2.2);
    out.extend(&bc[r2.1..]);
    let s: String = out.into_iter().collect();
    (s.matches('<').count() == s.matches('>').count()).then_some(s)
}

fn merge_para(base: &Para, ours: &Para, theirs: &Para) -> Para {
    if ours.html == theirs.html || theirs.html == base.html {
        return ours.clone();
    }
    if ours.html == base.html {
        return theirs.clone();
    }
    match merge_text(&base.html, &ours.html, &theirs.html) {
        Some(html) => Para { id: ours.id.clone(), html, ts: ours.ts.max(theirs.ts), by: newer(ours, theirs).by.clone() },
        None => newer(ours, theirs).clone(),
    }
}

/// `ours` is the authority's current state, `theirs` the incoming edit; both descend from `base`.
pub fn merge(base: &[Para], ours: &[Para], theirs: &[Para]) -> Vec<Para> {
    let index = |v: &[Para]| v.iter().map(|p| (p.id.clone(), p.clone())).collect::<HashMap<_, _>>();
    let (bm, om, tm) = (index(base), index(ours), index(theirs));
    let mut out: Vec<Para> = Vec::new();
    for p in ours {
        match (bm.get(&p.id), tm.get(&p.id)) {
            (Some(b), Some(t)) => out.push(merge_para(b, p, t)),
            (Some(b), None) => {
                // They deleted it; an edit on our side wins over a delete.
                if b.html != p.html {
                    out.push(p.clone());
                }
            }
            (None, Some(t)) => out.push(newer(p, t).clone()),
            (None, None) => out.push(p.clone()),
        }
    }
    let present: HashSet<String> = out.iter().map(|p| p.id.clone()).collect();
    let mut present = present;
    for (i, t) in theirs.iter().enumerate() {
        if present.contains(&t.id) {
            continue;
        }
        let revive = match bm.get(&t.id) {
            None => true,
            Some(b) => !om.contains_key(&t.id) && b.html != t.html,
        };
        if !revive {
            continue;
        }
        let pred = theirs[..i].iter().rev().find(|p| present.contains(&p.id)).map(|p| p.id.clone());
        let at = pred.and_then(|id| out.iter().position(|p| p.id == id)).map(|x| x + 1).unwrap_or(0);
        out.insert(at, t.clone());
        present.insert(t.id.clone());
    }
    out
}
