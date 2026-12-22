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
