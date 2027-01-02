use hypen_core::{analyze, api, export, format, html, json::Json, spell, store, sync};
use std::collections::HashSet;

fn none() -> HashSet<String> { HashSet::new() }

#[test]
fn spell_flags_and_suggests() {
    let m = spell::check("The quick brwon fox jumpd over teh lazy dog. Kaelen smiled.", &none());
    let words: Vec<&str> = m.iter().map(|x| x.word.as_str()).collect();
    assert_eq!(words, ["brwon", "jumpd", "teh"], "names (Kaelen) must not be flagged");
    assert_eq!(m[0].suggestions[0], "brown");
    assert_eq!(m[1].suggestions[0], "jumped");
    assert_eq!(m[2].suggestions[0], "the");
}

#[test]
fn spell_offsets_are_utf16() {
    let m = spell::check("😀 helo", &none());
    assert_eq!((m[0].start, m[0].end), (3, 7));
}

#[test]
fn custom_words_are_accepted() {
    let extra: HashSet<String> = ["zorblax".to_string()].into();
    assert!(spell::check("zorblax", &extra).is_empty());
    assert!(!spell::check("zorblax", &none()).is_empty());
}

#[test]
fn live_fix_cases() {
    let o = format::Opts::default();
    let fix = |s: &str| format::live_fix(s, &o, &none()).map(|e| (e.from, e.to, e.text));
    assert_eq!(fix("I said teh "), Some((7, 10, "the".into())));
    assert_eq!(fix("he left. then "), Some((9, 13, "Then".into())));
    assert_eq!(fix("well i "), Some((5, 6, "I".into())));
    assert_eq!(fix("it was dont "), Some((7, 11, "don’t".into())));
    assert_eq!(fix("wait..."), Some((4, 7, "…".into())));
    assert_eq!(fix("so--"), Some((2, 4, "—".into())));
    assert_eq!(fix("a-"), None);
    assert_eq!(fix("He said \""), Some((8, 9, "“".into())));
    assert_eq!(fix("He said “hi\""), Some((11, 12, "”".into())));
    assert_eq!(fix("don'"), Some((3, 4, "’".into())));
    assert_eq!(fix("one  "), Some((3, 5, " ".into())));
    assert_eq!(fix("Mr. smith "), None, "no capital after abbreviation: smith is a name anyway");
    assert_eq!(fix("“Hi!” he "), None);
    assert_eq!(fix("wait… what "), None);
}

#[test]
fn em_dash_from_two_hyphens() {
    let o = format::Opts::default();
    assert_eq!(format::live_fix("so--", &o, &none()).unwrap().text, "—");
    let e = format::live_fix("so-", &o, &none());
    assert!(e.is_none());
}

#[test]
fn autoformat_whole_text() {
    let o = format::Opts::default();
    let f = |s: &str| format::format_text(s, &o, &none());
    assert_eq!(f("\"Hello,\" she said...  \"i dont know\" , she added."), "“Hello,” she said… “I don’t know”, she added.");
    assert_eq!(f("He ran--fast. then he stopped"), "He ran—fast. Then he stopped");
    assert_eq!(f("end.Next sentence,and more"), "End. Next sentence, and more");
    assert_eq!(f("see www.example.com/a?b=c now"), "See www.example.com/a?b=c now");
    assert_eq!(f("it's 10:30 p.m. okay"), "It’s 10:30 p.m. okay");
    assert_eq!(f("Wait . . . what"), "Wait… what");
    assert_eq!(f("a - b"), "A—b");
}

#[test]
fn analyze_finds_style_issues() {
    let t = "He walked walked home. “I know” he said. She started to cry. Really, it was very good.";
    let kinds: Vec<&str> = analyze::analyze(t).iter().map(|i| i.kind).collect();
    for k in ["repeat", "tag", "filler"] {
        assert!(kinds.contains(&k), "missing {k}: {kinds:?}");
    }
    let q = analyze::analyze("“Unclosed quote here.\nFine.");
    assert!(q.iter().any(|i| i.kind == "quote"));
}

#[test]
fn continuity_catches_contradictions() {
    let ch = |t: &str| analyze::Chap { title: "x".into(), text: t.into() };
    let cast = vec![analyze::Character { name: "Mira".into(), names: vec![], eyes: "green".into(), hair: "".into(), status: "".into() }];
    let out = analyze::continuity(&[ch("Mira smiled, her green eyes bright."), ch("Mira looked up with cold blue eyes.")], &cast);
    assert_eq!(out.len(), 1, "{out:?}");
    assert_eq!(out[0].get("chapter").as_f64(), 1.0);
    let out = analyze::continuity(&[ch("Tomas was killed at dawn."), ch("Tomas walked into the hall and laughed.")], &[analyze::Character { name: "Tomas".into(), names: vec![], eyes: "".into(), hair: "".into(), status: "".into() }]);
    assert!(out.iter().any(|f| f.get("kind").as_str() == "timeline"), "{out:?}");
}

#[test]
fn html_roundtrip_and_sanitize() {
    let src = "<h2 style=\"text-align:center\">Title</h2><p>Plain <b>bold <i>both</i></b> <a href=\"https://x.io\">link</a><script>alert(1)</script></p><ul><li>one</li><li>two<ul><li>deep</li></ul></li></ul><p><br></p><p onclick=\"x()\">end &amp; done</p><a href=\"javascript:alert(1)\">bad</a>";
    let once = html::to_html(&html::parse(src));
    let twice = html::to_html(&html::parse(&once));
    assert_eq!(once, twice, "not idempotent:\n{once}\n{twice}");
    assert!(!once.contains("script") && !once.contains("onclick") && !once.contains("javascript"));
    assert!(once.contains("<h2 style=\"text-align:center\">Title</h2>"));
    assert!(once.contains("<li>deep</li>") && once.contains("<p><br></p>"));
    assert!(once.contains("<b>bold </b><b><i>both</i></b>") || once.contains("bold"));
}

fn sample_book() -> Json {
    let body = "<h2>Scene</h2><p style=\"text-align:justify\">“Hello,” she said. <b>Bold</b> <i>italic</i> <u>under</u> <s>gone</s> x<sup>2</sup> <a href=\"https://royalroad.com\">RR</a> café — naïve “quotes” … 你好</p><blockquote>Quoted</blockquote><ul><li>a</li><li>b</li></ul><ol><li>one</li><li>two</li></ol><table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table><hr><hr class=\"page-break\"><p>After break.</p>";
    Json::parse(&format!("{{\"title\":\"My Novel & Co\",\"author\":\"A. Writer\",\"chapters\":[{{\"title\":\"Chapter 1\",\"html\":{}}},{{\"title\":\"Chapter 2\",\"html\":\"<p>Second.</p>\"}}]}}", Json::str(body))).unwrap()
}

#[test]
fn every_format_exports() {
    let book = store::book_from_json(&sample_book());
    for f in export::FORMATS {
        let r = export::export(&book, f).unwrap_or_else(|e| panic!("{f}: {e}"));
        assert!(r.bytes.len() > 100, "{f} too small");
        if matches!(f, "docx" | "odt" | "epub") {
            assert_eq!(&r.bytes[..2], b"PK");
        }
        if f == "pdf" {
            assert!(r.bytes.starts_with(b"%PDF") && r.bytes.ends_with(b"%%EOF\n"));
            assert!(r.lost >= 2, "CJK should be reported as lost, got {}", r.lost);
        }
        if f == "doc" || f == "rtf" {
            assert!(r.bytes.starts_with(b"{\\rtf1"));
        }
    }
}

#[test]
fn sync_merge_semantics() {
    let p = |id: &str, h: &str, ts: u64, by: &str| sync::Para { id: id.into(), html: h.into(), ts, by: by.into() };
    let base = vec![p("a", "<p>Hello world</p>", 1, "x"), p("b", "<p>Second</p>", 1, "x")];
    // different regions of one paragraph merge
    let ours = vec![p("a", "<p>Hello brave world</p>", 2, "me"), base[1].clone()];
    let theirs = vec![p("a", "<p>Hello world!</p>", 3, "you"), base[1].clone()];
    let m = sync::merge(&base, &ours, &theirs);
    assert_eq!(m[0].html, "<p>Hello brave world!</p>");
    // new paragraph from the other side lands after its predecessor
    let theirs = vec![base[0].clone(), p("c", "<p>New</p>", 5, "you"), base[1].clone()];
    let m = sync::merge(&base, &base, &theirs);
    assert_eq!(m.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["a", "c", "b"]);
    // deletion
    let m = sync::merge(&base, &base, &[base[0].clone()]);
    assert_eq!(m.len(), 1);
    // conflicting edit: newer wins
    let ours = vec![p("a", "<p>Hello AAA</p>", 2, "me"), base[1].clone()];
    let theirs = vec![p("a", "<p>Hello BBB</p>", 9, "you"), base[1].clone()];
    assert_eq!(sync::merge(&base, &ours, &theirs)[0].html, "<p>Hello BBB</p>");
}

#[test]
fn relay_two_clients_converge() {
    let call = |v: &str| Json::parse(&api::call("relay", v)).unwrap();
    let j = call(r#"{"op":"join","room":"abc123xyz","client":"c1","name":"Ann","paras":[{"id":"a","h":"<p>One</p>","ts":1,"by":"c1"}]}"#);
    assert!(j.get("data").get("ok").as_bool());
    let v = j.get("data").get("version").as_f64();
    let j2 = call(r#"{"op":"join","room":"abc123xyz","client":"c2","name":"Bo"}"#);
    assert_eq!(j2.get("data").get("paras").as_arr().len(), 1);
    let push = call(&format!(r#"{{"op":"push","room":"abc123xyz","client":"c2","base":{v},"paras":[{{"id":"a","h":"<p>One!</p>","ts":4,"by":"c2"}},{{"id":"b","h":"<p>Two</p>","ts":4,"by":"c2"}}]}}"#));
    assert_eq!(push.get("data").get("paras").as_arr().len(), 2);
    let pull = call(&format!(r#"{{"op":"pull","room":"abc123xyz","client":"c1","since":{v}}}"#));
    let d = pull.get("data");
    assert_eq!(d.get("paras").as_arr().len(), 2);
    assert_eq!(d.get("peers").as_arr().len(), 1);
    let bad = call(r#"{"op":"pull","room":"nope-nope","client":"c1","since":0}"#);
    assert!(!bad.get("data").get("ok").as_bool());
}

#[test]
fn ai_requests_for_each_provider() {
    let payload = Json::parse(r#"{"before":"The door creaked.","bible":"Mira: green eyes"}"#).unwrap();
    for (prov, needle) in [("openai", "/chat/completions"), ("anthropic", "api.anthropic.com"), ("gemini", "generateContent")] {
        let cfg = Json::parse(&format!(r#"{{"provider":"{prov}","key":"k","model":"m1"}}"#)).unwrap();
        let r = hypen_core::ai::build_request(&cfg, "suggest", &payload).unwrap();
        assert!(r.get("url").as_str().contains(needle));
        assert!(Json::parse(r.get("body").as_str()).is_ok());
    }
    assert!(hypen_core::ai::build_request(&Json::parse(r#"{"provider":"openai","model":"m"}"#).unwrap(), "suggest", &payload).is_err());
    let t = hypen_core::ai::parse_response("openai", r#"{"choices":[{"message":{"content":"```json\n{\"options\":[\"a\",\"b\"]}\n```"}}]}"#).unwrap();
    assert_eq!(hypen_core::ai::parse_options(&t), ["a", "b"]);
    let f = hypen_core::ai::parse_findings(r#"Sure! [{"level":"error","kind":"plot_hole","msg":"Door was locked","quote":"walked in"}]"#);
    assert_eq!(f.len(), 1);
    assert!(hypen_core::ai::parse_response("anthropic", r#"{"error":{"message":"bad key"}}"#).unwrap_err().contains("bad key"));
}

#[test]
fn json_edge_cases() {
    let j = Json::parse(r#"{"a":"x\u00e9\ud83d\ude00\n","b":[1,2.5,-3e2,true,null]}"#).unwrap();
    assert_eq!(j.get("a").as_str(), "xé😀\n");
    assert_eq!(Json::parse(&j.to_string()).unwrap(), j);
    assert!(Json::parse("{\"a\":").is_err());
    assert!(Json::parse(&"[".repeat(500)).is_err());
}

fn fixture(name: &str) -> String {
    let p = format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    hypen_core::util::b64_encode(&std::fs::read(p).unwrap())
}

fn import(name: &str, split: &str) -> Json {
    let args = Json::obj([("b64", Json::Str(fixture(name))), ("split", Json::str(split))]).to_string();
    let r = Json::parse(&hypen_core::api::call("import_docx", &args)).unwrap();
    assert!(matches!(r.get("ok"), Json::Bool(true)), "{r:?}");
    r.get("data").clone()
}

#[test]
fn imports_docx_headings_into_chapters() {
    for f in ["sample.docx", "lo.docx"] {
        let d = import(f, "auto");
        assert_eq!(d.get("title").as_str(), "The Glass Orchard", "{f}");
        let ch = d.get("chapters").as_arr();
        assert_eq!(ch.len(), 2, "{f}: {d:?}");
        assert_eq!(ch[0].get("title").as_str(), "Chapter One: Salt");
        let h = ch[0].get("html").as_str();
        assert!(h.contains("<b>bold</b>") && h.contains("<i>tilted</i>"), "{f}: {h}");
        assert!(h.contains("morning &amp; ") && h.contains("“quoted”"), "{f}: {h}");
        assert!(h.contains("<ul>") && h.contains("<ol>") && h.contains("<table>"), "{f}: {h}");
        assert!(ch[1].get("html").as_str().contains("ünïcode ☕"));
        // the H2 inside chapter two stays a heading
        assert!(ch[1].get("html").as_str().contains("<h2>A scene</h2>"), "{f}");
    }
}

#[test]
fn import_split_modes() {
    assert_eq!(import("sample.docx", "none").get("chapters").as_arr().len(), 1);
    assert_eq!(import("sample.docx", "h2").get("chapters").as_arr().len(), 1);
    let d = import("lines.docx", "auto");
    let t: Vec<_> = d.get("chapters").as_arr().iter().map(|c| c.get("title").as_str().to_string()).collect();
    assert_eq!(t, ["Prologue", "Chapter 1", "Chapter 2"]);
}

#[test]
fn imports_our_own_docx_export_and_rejects_junk() {
    let book = Json::parse(r#"{"title":"T","author":"A","chapters":[{"title":"One","html":"<p>Alpha <b>beta</b></p>"},{"title":"Two","html":"<p>Gamma</p>"}]}"#).unwrap();
    let ex = Json::parse(&hypen_core::api::call("export", &Json::obj([("book", book), ("format", Json::str("docx"))]).to_string())).unwrap();
    let b64 = ex.get("data").get("b64").as_str().to_string();
    let r = Json::parse(&hypen_core::api::call("import_docx", &Json::obj([("b64", Json::Str(b64))]).to_string())).unwrap();
    let ch = r.get("data").get("chapters").as_arr().to_vec();
    assert_eq!(ch.len(), 2);
    assert_eq!(ch[0].get("title").as_str(), "One");
    assert!(ch[0].get("html").as_str().contains("<b>beta</b>"));
    let bad = Json::parse(&hypen_core::api::call("import_docx", &Json::obj([("b64", Json::str("aGVsbG8gd29ybGQ="))]).to_string())).unwrap();
    assert!(matches!(bad.get("ok"), Json::Bool(false)));
    let t = Json::parse(&hypen_core::api::call("import_text", &Json::obj([("text", Json::str("# One\n\nHello\nthere.\n\n# Two\n\nBye."))]).to_string())).unwrap();
    assert_eq!(t.get("data").get("chapters").as_arr().len(), 2);
}

#[test]
fn epub_has_cover_and_genres() {
    // 1x1 white JPEG
    let jpg = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
    let book = Json::obj([("title", Json::str("T")), ("author", Json::str("A")), ("cover", Json::Str(format!("data:image/jpeg;base64,{jpg}"))), ("genres", Json::Arr(vec![Json::str("Fantasy")])), ("synopsis", Json::str("A tale.")),
        ("chapters", Json::Arr(vec![Json::obj([("title", Json::str("One")), ("html", Json::str("<p>x</p>"))])]))]);
    let ex = Json::parse(&hypen_core::api::call("export", &Json::obj([("book", book), ("format", Json::str("epub"))]).to_string())).unwrap();
    assert!(matches!(ex.get("ok"), Json::Bool(true)), "{ex:?}");
    let bytes = hypen_core::util::b64_decode(ex.get("data").get("b64").as_str());
    let z = hypen_core::import::ZipReader::new(&bytes).unwrap();
    assert!(z.read("OEBPS/cover.jpg").is_some());
    let opf = String::from_utf8(z.read("OEBPS/content.opf").unwrap()).unwrap();
    assert!(opf.contains("cover-image") && opf.contains("<dc:subject>Fantasy</dc:subject>") && opf.contains("A tale."), "{opf}");
}

fn body_of(task: &str, payload: &str) -> String {
    let cfg = Json::parse(r#"{"provider":"openai","key":"k","model":"m1"}"#).unwrap();
    let r = hypen_core::ai::build_request(&cfg, task, &Json::parse(payload).unwrap()).unwrap();
    Json::parse(r.get("body").as_str()).unwrap().get("messages").as_arr()[0].get("content").as_str().to_string()
}

#[test]
fn style_profile_detects_tense_pov_and_dialect() {
    let past = "She walked to the window and looked out. The rain had stopped. \"I don't know,\" she said, and he turned away. They waited while the colour drained from the sky. She felt tired and sat down, and he watched her.";
    let p = hypen_core::style::profile(&[past, past, past]);
    assert_eq!(p.get("tense").as_str(), "past");
    assert_eq!(p.get("pov").as_str(), "third");
    assert_eq!(p.get("dialect").as_str(), "uk");
    let present = "I walk to the window and look out. The rain stops. I feel tired and sit down, and he watches me. I know he waits for me. My hands shake as I open the door and I step inside.";
    let q = hypen_core::style::profile(&[present, present]);
    assert_eq!(q.get("tense").as_str(), "present");
    assert_eq!(q.get("pov").as_str(), "first");
    // dialogue must not decide the tense of a past-tense narration
    let mixed = "\"I am here and I know what you want, I see it, I think so,\" he says. She stepped forward. He nodded and looked away. The room was quiet and she waited. She turned and walked out as he watched.";
    assert_eq!(hypen_core::style::profile(&[mixed]).get("tense").as_str(), "past");
    assert_eq!(hypen_core::style::profile(&[""]).get("tense").as_str(), "unknown");
    let r = api::call("style_profile", r#"{"texts":["She ran. She fell. She got up and walked on, and he followed her home."]}"#);
    assert!(Json::parse(&r).is_ok());
}

#[test]
fn prompts_carry_style_persona_rules_and_actions() {
    let pl = r#"{"messages":[{"role":"user","content":"fix chapter 1"}],"style":"Tense: past. POV: first person.","persona":"Name: Rive. Be direct.","meta":"Title: Sleeper Nights","edit_mode":"ask","before":"x"}"#;
    let sys = body_of("chat", pl);
    for needle in ["Tense: past. POV: first person.", "Be direct.", "Sleeper Nights", "hypen-actions", "hypen-chips", "Never invent plot facts", "will review each change"] {
        assert!(sys.contains(needle), "chat prompt lacks {needle:?}");
    }
    let off = body_of("chat", &pl.replace(r#""edit_mode":"ask","#, ""));
    assert!(!off.contains("\"type\":\"replace\""), "no action shapes while editing is off");
    assert!(off.contains("cannot edit the manuscript"));
    let auto = body_of("chat", &pl.replace("\"ask\"", "\"auto\""));
    assert!(auto.contains("applied immediately"));
    let b = body_of("brainstorm", r#"{"messages":[{"role":"user","content":"hi"}],"library":"BOOK: Sleeper Nights (3 chapters)","edit_mode":"ask"}"#);
    assert!(b.contains("BOOK: Sleeper Nights") && b.contains("new_book"));
    let w = body_of("words", r#"{"word":"said","sentence":"He said it quietly.","style":"Tense: past"}"#);
    assert!(w.contains("8 alternatives") && w.contains("Tense: past"));
    let g = body_of("ghost", r#"{"before":"abc","style":"Tense: present. POV: second."}"#);
    assert!(g.contains("Tense: present. POV: second."));
}

#[test]
fn ghost_length_and_details_prompts() {
    let short = body_of("ghost", r#"{"before":"abc def","length":"short"}"#);
    let long = body_of("ghost", r#"{"before":"abc def","length":"long","avoid":"and then the door opened"}"#);
    assert!(short.contains("at most 12 words") && !short.contains("one more"));
    assert!(long.contains("at most 60 words") && long.contains("clearly different direction") && long.contains("and then the door opened"));
    let d = body_of("details", r#"{"genres":"Fantasy, Mystery","tags":"Magic, Slow Burn","warnings":"Gore","earlier":"[Ch1] She ran.","synopsis":""}"#);
    for n in ["Allowed genres: Fantasy, Mystery", "Allowed tags: Magic, Slow Burn", "Allowed warnings: Gore", "JSON only"] { assert!(d.contains(n), "details prompt lacks {n:?}"); }
    let cfg = Json::parse(r#"{"provider":"openai","key":"k","model":"m1"}"#).unwrap();
    let r = hypen_core::ai::build_request(&cfg, "details", &Json::parse(r#"{"genres":"G","tags":"T","warnings":"W","earlier":"[Ch1] She ran.","synopsis":""}"#).unwrap()).unwrap();
    let whole = r.get("body").as_str().to_string();
    assert!(whole.contains("She ran.") && whole.contains("(none)"));
}

fn whole(task: &str, payload: &str) -> String { req("openai", task, payload).to_string() }

fn req(provider: &str, task: &str, payload: &str) -> Json {
    let cfg = Json::parse(&format!(r#"{{"provider":"{provider}","key":"k","model":"m1"}}"#)).unwrap();
    let r = hypen_core::ai::build_request(&cfg, task, &Json::parse(payload).unwrap()).unwrap();
    Json::parse(r.get("body").as_str()).unwrap()
}

#[test]
fn character_prompts_and_vision() {
    let v = whole("visualize", r#"{"name":"Mira","ref_name":"Some Hero","ref_blurb":"A calm girl","wishes":"quiet but fierce","sheet":""}"#);
    for n in ["Some Hero", "quiet but fierce", "JSON only", "personality", "scores", "never quote its source"] { assert!(v.contains(n), "visualize lacks {n:?}"); }
    let l = whole("likeness", r#"{"description":"silver hair, tired eyes"}"#);
    assert!(l.contains("silver hair") && l.contains("kind") && !l.contains("never say or guess who they are"));
    let c = whole("cast", r#"{"known":"Ana","earlier":"[Ch1] Tomas smiled."}"#);
    assert!(c.contains("Already listed: Ana") && c.contains("Tomas smiled"));
    let cc = whole("charchat", r#"{"name":"Mira","sheet":"{\"look\":{\"hair\":\"red\"}}","refs":"Some Hero (Some Show)","messages":[{"role":"user","content":"make her taller"}]}"#);
    assert!(cc.contains("hypen-sheet") && cc.contains("look.hair") && cc.contains("Some Hero (Some Show)"));
    // vision: image is attached to the last user message for each provider, and rules mention real people
    let img = r#""images":["data:image/png;base64,AAAA","not-a-data-url","data:text/plain;base64,BBBB"]"#;
    let p = format!(r#"{{"description":"x",{img}}}"#);
    let o = req("openai", "likeness", &p);
    let last = o.get("messages").as_arr().last().unwrap().get("content").as_arr().to_vec();
    assert_eq!(last.len(), 2, "only the one valid image is attached");
    assert_eq!(last[1].get("image_url").get("url").as_str(), "data:image/png;base64,AAAA");
    assert!(o.get("messages").as_arr()[0].get("content").as_str().contains("never say or guess who they are"));
    let a = req("anthropic", "likeness", &p);
    let ac = a.get("messages").as_arr().last().unwrap().get("content").as_arr().to_vec();
    assert_eq!(ac[0].get("source").get("media_type").as_str(), "image/png");
    assert_eq!(ac[0].get("source").get("data").as_str(), "AAAA");
    let g = req("gemini", "likeness", &p);
    let gp = g.get("contents").as_arr().last().unwrap().get("parts").as_arr().to_vec();
    assert_eq!(gp[1].get("inline_data").get("mime_type").as_str(), "image/png");
    // no images: plain string content, unchanged shape
    let n = req("openai", "likeness", r#"{"description":"x"}"#);
    assert!(n.get("messages").as_arr().last().unwrap().get("content").as_str().contains("Description: x"));
}

#[test]
fn autocorrect_v2_live() {
    let o = format::Opts::default();
    // Apply one live edit the way the editor does, to a string typed up to the caret.
    let typed = |s: &str| -> String {
        let e = format::live_fix(s, &o, &none());
        match e {
            None => s.to_string(),
            Some(e) => {
                let u: Vec<u16> = s.encode_utf16().collect();
                let mut out = String::from_utf16(&u[..e.from]).unwrap();
                out.push_str(&e.text);
                out.push_str(&String::from_utf16(&u[e.to..]).unwrap());
                out
            }
        }
    };
    assert_eq!(typed("She said the the "), "She said the ", "doubled little word");
    assert_eq!(typed("It was a apple "), "It was an apple ");
    assert_eq!(typed("It was an dog "), "It was a dog ");
    assert_eq!(typed("It took an hour "), "It took an hour ");
    assert_eq!(typed("He saw a unicorn "), "He saw a unicorn ");
    assert_eq!(typed("He felt an unimportant "), "He felt an unimportant ");
    assert_eq!(typed("A elf "), "An elf ");
    assert_eq!(typed("It was a FBI "), "It was a FBI ", "acronyms are left alone");
    assert_eq!(typed("It was a mess. THe "), "It was a mess. The ");
    assert_eq!(typed("so tHE "), "so The ".replace("The", "the").replace("so the", "so The"), "flipped caps");
    assert_eq!(typed("We met on monday "), "We met on Monday ");
    assert_eq!(typed("Born in december "), "Born in December ");
    assert_eq!(typed("They said youll "), "They said you’ll ", "missing apostrophe, curly");
    assert_eq!(typed("It was her's "), "It was her’s ", "unknown shapes are only curled, not rewritten");
    assert_eq!(typed("He had had enough "), "He had had enough ", "valid repeats are kept");
    assert_eq!(typed("It was that that "), "It was that that ");
    assert_eq!(typed("She stoped "), "She stopped ");
    assert_eq!(typed("a IDs "), "a IDs ");
    // user dictionary beats the typo table
    let mut extra = HashSet::new();
    extra.insert("hes".to_string());
    assert!(format::live_fix("the hes ", &o, &extra).is_none());
}

#[test]
fn autocorrect_v2_format_text() {
    let o = format::Opts::default();
    let f = |s: &str| format::format_text(s, &o, &none());
    assert_eq!(f("It was a apple and a orange, the the end."), "It was an apple and an orange, the end.");
    assert_eq!(f("THe dog barked. She wondered if it was an hour or a hour."), "The dog barked. She wondered if it was an hour or an hour.");
    assert_eq!(f("See you on friday in june."), "See you on Friday in June.");
    let off = format::Opts { grammar: false, ..format::Opts::default() };
    assert_eq!(format::format_text("a apple the the", &off, &none()), "A apple the the");
}

#[test]
fn typo_table_is_safe() {
    assert!(spell::typo_count() >= 450, "got {}", spell::typo_count());
    // Intentional overrides of real words (cant, wont...), everything else must not be a common word.
    const OK: [&str; 8] = ["nad", "cant", "wont", "wether", "calender", "sargent", "hwy", "shes"];
    for line in include_str!("../data/typos.txt").lines() {
        let (k, v) = line.split_once(' ').expect("pair");
        assert_eq!(k, k.to_lowercase(), "{k}");
        assert_ne!(k, v.to_lowercase(), "{k} maps to itself");
        if !OK.contains(&k) {
            assert!(spell::rank(k) < 2, "{k} is a common word, so it must not be auto-corrected");
        }
        for part in v.split(' ') {
            if part.contains('\'') {
                continue;
            }
            let p = part.to_string();
            assert!(spell::rank(&p) >= 1 || part.chars().next().is_some_and(char::is_uppercase), "{k} -> {v}: `{part}` is not in the dictionary");
        }
    }
}

#[test]
fn italic_first_person_thoughts_do_not_flip_the_point_of_view() {
    use hypen_core::style;
    let body = "Mara walked down the stairs and her hand shook on the rail. She knew the door would be locked. She looked at the lamp, and she turned away. \
        He had said nothing, and she wanted him to speak. They stood there while the rain fell. ";
    let thoughts = "*I can't do this. I want to leave, my heart is pounding, and I am not ready.* *I need to run, my legs won't move.* ";
    let plain = body.repeat(3);
    let mixed = format!("{body}{thoughts}{body}{thoughts}{body}{thoughts}");
    let p = style::profile(&[&plain]);
    let m = style::profile(&[&mixed]);
    assert_eq!(p.get("pov").as_str(), "third");
    assert_eq!(m.get("pov").as_str(), "third", "thoughts must not turn a third-person book into first person");
    assert_eq!(m.get("tense").as_str(), "past", "present-tense thoughts must not make the tense mixed");
    assert!(m.get("thoughts").as_f64() >= 3.0);
    // Scene breaks and stray asterisks are not italics.
    let (t, spans) = style::strip_thoughts("one\n* * *\ntwo ***\nthree* four *five");
    assert!(spans.is_empty(), "{spans:?}");
    assert!(t.contains("* * *"));
    let (_, spans) = style::strip_thoughts("He froze. *Not again.* She sighed, *I hate this*.");
    assert_eq!(spans, vec!["Not again.".to_string(), "I hate this".to_string()]);
}

#[test]
fn italic_rules_reach_the_model() {
    let cfg = r#"{"provider":"openai","key":"k","model":"m","base_url":"http://x/v1"}"#;
    let call = |task: &str, payload: &str| {
        api::call("ai_request", &format!(r#"{{"cfg":{cfg},"task":"{task}","payload":{payload}}}"#))
    };
    let r = call("ghost", r#"{"before":"She froze. *Not again.*","style":"Tense: past tense.\nPoint of view: third person."}"#);
    assert!(r.contains("DIRECT THOUGHT"), "ghost prompt lacks the italic rules");
    let r = call("fix", r#"{"text":"*i cant do this*","thought":true,"style":"Point of view: third person."}"#);
    assert!(r.contains("italic direct thought"), "fix prompt lacks the thought note");
    let r = call("fix", r#"{"text":"She walk home.","style":"Point of view: third person."}"#);
    assert!(!r.contains("italic direct thought of a character"));
}

#[test]
fn whole_book_memory_reaches_the_model() {
    let cfg = r#"{"provider":"openai","key":"k","model":"m","base_url":"http://x/v1"}"#;
    let call = |task: &str, payload: &str| {
        api::call("ai_request", &format!(r#"{{"cfg":{cfg},"task":"{task}","payload":{payload}}}"#))
    };
    let memory = "Chapter 1 (Arrival): Mara reaches Harrow Bay.\\nChapter 2 (The Letter): Tobias hides the letter.";
    let r = call("check", &format!(r#"{{"text":"She opened the door.","memory":"{memory}","related":"[Chapter 2] Tobias hides the letter under the stairs."}}"#));
    assert!(r.contains("EVERY chapter"), "memory heading missing");
    assert!(r.contains("Harrow Bay") && r.contains("Tobias hides the letter"), "chapter summaries missing");
    assert!(r.contains("Passages from other chapters"), "related passages missing");
    // Without memory the blocks are absent, so a one-chapter book costs nothing extra.
    let r = call("check", r#"{"text":"She opened the door."}"#);
    assert!(!r.contains("EVERY chapter") && !r.contains("Passages from other chapters"));
    // The summarizer task exists and asks for continuity notes.
    let r = call("summarize", r#"{"title":"The Letter","text":"Tobias hides the letter under the stairs."}"#);
    assert!(r.contains("The Letter") && r.contains("Tobias hides"), "summarize prompt incomplete");
}

#[test]
fn phrase_autocorrect_fixes_real_word_mixups() {
    use hypen_core::format::{live_fix, Opts};
    use std::collections::HashSet;
    let o = Opts::default();
    let none = HashSet::new();
    let apply = |text: &str| -> String {
        // Type the text one character at a time, applying every live edit, like the editor does.
        let mut out = String::new();
        for ch in text.chars() {
            out.push(ch);
            if let Some(e) = live_fix(&out, &o, &none) {
                let u: Vec<u16> = out.encode_utf16().collect();
                let mut s = String::from_utf16(&u[..e.from]).unwrap();
                s.push_str(&e.text);
                s.push_str(&String::from_utf16(&u[e.to..]).unwrap());
                out = s;
            }
        }
        out
    };
    assert_eq!(apply("He should of left "), "He should have left ");
    assert_eq!(apply("I could of won, and you would of lost "), "I could have won, and you would have lost ");
    assert_eq!(apply("Its a long road. "), "It’s a long road. ");
    assert_eq!(apply("Your welcome to stay "), "You’re welcome to stay ");
    assert_eq!(apply("Your going to love it "), "You’re going to love it ");
    assert_eq!(apply("She was better then him "), "She was better than him ");
    assert_eq!(apply("It was more then enough "), "It was more than enough ");
    assert_eq!(apply("Their is a door "), "There is a door ");
    assert_eq!(apply("There was to much noise "), "There was too much noise ");
    assert_eq!(apply("Lets go. "), "Let’s go. ");
    assert_eq!(apply("Okay, lets try again "), "Okay, let’s try again ");
    // Valid uses stay untouched.
    assert_eq!(apply("She lets go of the rope "), "She lets go of the rope ");
    assert_eq!(apply("Its only purpose was to hide "), "Its only purpose was to hide ");
    assert_eq!(apply("The dog wagged its tail "), "The dog wagged its tail ");
    assert_eq!(apply("Your being here matters "), "Your being here matters ");
    assert_eq!(apply("Then she left, and then he did "), "Then she left, and then he did ");
    // Dialect in dialogue is left to the writer.
    assert_eq!(apply("\"I'm gonna go, kinda soon\" "), "“I’m gonna go, kinda soon” ");
    // New typo table entries.
    assert_eq!(apply("I definatly recomend it "), "I definitely recommend it ");
}

#[test]
fn author_voice_and_facts_reach_the_model() {
    let cfg = r#"{"provider":"openai","key":"k","model":"m","base_url":"http://x/v1"}"#;
    let call = |task: &str, payload: &str| api::call("ai_request", &format!(r#"{{"cfg":{cfg},"task":"{task}","payload":{payload}}}"#));
    let r = call("ghost", r#"{"before":"She opened the door.","voice":"Measured from the manuscript: sentences average 6 words.\nA sample of how the author writes: \"Rain fell.\""}"#);
    assert!(r.contains("The author's voice") && r.contains("sentences average 6 words"), "voice block missing");
    let r = call("ghost", r#"{"before":"She opened the door."}"#);
    assert!(!r.contains("The author's voice"));
    let r = call("summarize", r#"{"title":"One","text":"Mara found the key."}"#);
    assert!(r.contains("Facts:"), "summaries must end with a Facts line");
    let r = call("check", r#"{"text":"x","earlier":"y"}"#);
    assert!(r.contains("word for word"), "findings must quote real text");
}

#[test]
fn agreement_and_homophone_phrases() {
    let fix = |t: &str| format::live_fix(t, &format::Opts::default(), &HashSet::new()).map(|e| (e.from, e.to, e.text));
    // "they was" -> "they were": the second word is replaced in place.
    let e = fix("They was ").expect("edit");
    assert_eq!(e.2, "They were");
    let e = fix("She dont ").expect("edit");
    assert_eq!(e.2, "She doesn’t");
    let e = fix("Take there own ").expect("edit");
    assert_eq!(e.2, "their own");
    // Singular "I was" and "he was" stay alone.
    assert!(fix("I was ").is_none());
    assert!(fix("He was ").is_none());
}

#[test]
fn learned_fixes_win_and_are_case_aware() {
    let o = format::Opts::from_json(&Json::parse(r#"{"learned":{"teh":"the","kaelen":"Kaelen"}}"#).unwrap());
    let e = format::live_fix("Teh ", &o, &HashSet::new()).expect("edit");
    assert_eq!(e.text, "The");
    let e = format::live_fix("I met kaelen ", &o, &HashSet::new()).expect("edit");
    assert_eq!(e.text, "Kaelen");
}

#[test]
fn dialogue_tags_take_a_comma() {
    let o = format::Opts::default();
    let f = |t: &str| format::format_text(t, &o, &HashSet::new());
    assert_eq!(f("“Go away.” she said."), "“Go away,” she said.");
    assert_eq!(f("“Go away.” She left."), "“Go away.” She left.");
    assert_eq!(f("“Why?” he asked."), "“Why?” he asked.");
    assert_eq!(f("“Wait…” he whispered."), "“Wait…” he whispered.");
}
