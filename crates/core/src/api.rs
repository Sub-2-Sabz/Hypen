//! The single door between the UI and the core: `call(name, json_args) -> json_reply`.
use crate::{ai, analyze, doc, export, format, html, http, import, json::Json, relay::Relay, spell, store, util};
use std::collections::HashSet;
use std::sync::{Arc, Mutex, OnceLock};

fn relay() -> &'static Mutex<Relay> {
    static R: OnceLock<Mutex<Relay>> = OnceLock::new();
    R.get_or_init(|| Mutex::new(Relay::default()))
}

fn extra(a: &Json) -> HashSet<String> {
    a.get("extra").as_arr().iter().map(|w| spell::norm(w.as_str())).filter(|w| !w.is_empty()).collect()
}

fn strs(v: Vec<String>) -> Json {
    Json::Arr(v.into_iter().map(Json::Str).collect())
}

/// Handle one relay request; shared by the in-app host and the standalone server.
pub fn relay_rpc(body: &str) -> String {
    match Json::parse(body) {
        Ok(j) => relay().lock().map(|mut r| r.handle(&j)).unwrap_or_else(|_| Json::obj([("ok", Json::Bool(false))])).to_string(),
        Err(e) => Json::obj([("ok", Json::Bool(false)), ("error", Json::Str(e))]).to_string(),
    }
}

/// The address other devices on this network can reach us at (no packets are sent).
fn lan_ip() -> String {
    std::net::UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| s.connect("192.0.2.1:9").and_then(|_| s.local_addr()))
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".into())
}

/// Serve the relay on `addr` in the background (used by "Host a session" in the app).
pub fn relay_host(addr: &str) -> Result<String, String> {
    let h: http::Handler = Arc::new(|r: http::Request| {
        if r.path.starts_with("/rpc") && r.method == "POST" {
            http::Response::json(relay_rpc(&String::from_utf8_lossy(&r.body)))
        } else if r.path == "/health" {
            http::Response::text(200, "hypen-relay ok")
        } else {
            http::Response::text(404, "not found")
        }
    });
    http::serve_background(addr, h).map(|a| a.to_string()).map_err(|e| format!("Could not start sharing: {e}"))
}

fn run(name: &str, a: &Json) -> Result<Json, String> {
    Ok(match name {
        "ping" => Json::str("hypen-core"),
        "spell_check" => Json::Arr(
            spell::check(a.get("text").as_str(), &extra(a))
                .into_iter()
                .map(|m| Json::obj([("s", Json::Num(m.start as f64)), ("e", Json::Num(m.end as f64)), ("w", Json::Str(m.word)), ("sug", strs(m.suggestions))]))
                .collect(),
        ),
        "suggest" => strs(spell::suggest(a.get("word").as_str(), &extra(a), 6)),
        "live_fix" => match format::live_fix(a.get("before").as_str(), &format::Opts::from_json(a.get("opts")), &extra(a)) {
            Some(e) => Json::obj([("from", Json::Num(e.from as f64)), ("to", Json::Num(e.to as f64)), ("text", Json::Str(e.text))]),
            None => Json::Null,
        },
        "autoformat" => Json::Str(format::format_text(a.get("text").as_str(), &format::Opts::from_json(a.get("opts")), &extra(a))),
        "stats" => analyze::stats(a.get("text").as_str()),
        "style_profile" => {
            let texts: Vec<&str> = a.get("texts").as_arr().iter().map(|t| t.as_str()).collect();
            crate::style::profile(&texts)
        }
        "analyze" => Json::Arr(analyze::analyze(a.get("text").as_str()).iter().map(analyze::Issue::to_json).collect()),
        "continuity" => {
            let chapters: Vec<analyze::Chap> = a.get("chapters").as_arr().iter().map(|c| analyze::Chap { title: c.get("title").as_str().into(), text: c.get("text").as_str().into() }).collect();
            let cast: Vec<analyze::Character> = a
                .get("cast")
                .as_arr()
                .iter()
                .map(|c| analyze::Character {
                    name: c.get("name").as_str().into(),
                    names: c.get("aliases").as_str().split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
                    eyes: c.get("eyes").as_str().into(),
                    hair: c.get("hair").as_str().into(),
                    status: c.get("status").as_str().into(),
                })
                .collect();
            Json::Arr(analyze::continuity(&chapters, &cast))
        }
        "export" => {
            let book = store::book_from_json(a.get("book"));
            let r = export::export(&book, a.get("format").as_str())?;
            Json::obj([("ext", Json::str(r.ext)), ("mime", Json::str(r.mime)), ("b64", Json::Str(util::b64_encode(&r.bytes))), ("lost", Json::Num(r.lost as f64)), ("size", Json::Num(r.bytes.len() as f64))])
        }
        "clean_html" => Json::Str(html::to_html(&html::parse(a.get("html").as_str()))),
        "plain" => Json::Str(doc::plain_text(&html::parse(a.get("html").as_str()))),
        "royal_road" => {
            let (h, p) = store::royal_road_html(a.get("title").as_str(), a.get("html").as_str(), a.get("before").as_str(), a.get("after").as_str());
            Json::obj([("html", Json::Str(h)), ("text", Json::Str(p))])
        }
        "word_diff" => {
            let (add, del) = store::word_diff(a.get("old").as_str(), a.get("new").as_str());
            Json::obj([("added", Json::Num(add as f64)), ("removed", Json::Num(del as f64))])
        }
        "import_docx" | "import_html" | "import_text" => {
            let split = if a.get("split").as_str().is_empty() { "auto" } else { a.get("split").as_str() };
            let (title, blocks, skipped) = match name {
                "import_docx" => {
                    let i = import::parse_docx(&util::b64_decode(a.get("b64").as_str()))?;
                    (i.title, i.blocks, i.skipped_images)
                }
                "import_html" => (String::new(), html::parse(a.get("html").as_str()), 0),
                _ => (String::new(), import::parse_text(a.get("text").as_str()), 0),
            };
            let fallback = if title.is_empty() { a.get("name").as_str() } else { title.as_str() };
            let fallback = if fallback.is_empty() { "Chapter 1" } else { fallback }.to_string();
            let chapters = import::parts_to_chapters(import::split_chapters(blocks, split, &fallback));
            Json::obj([
                ("title", Json::Str(title)),
                ("skipped_images", Json::Num(skipped as f64)),
                ("chapters", Json::Arr(chapters.into_iter().map(|(t, h, w)| Json::obj([("title", Json::Str(t)), ("html", Json::Str(h)), ("words", Json::Num(w as f64))])).collect())),
            ])
        }
        "ai_request" => ai::build_request(a.get("cfg"), a.get("task").as_str(), a.get("payload"))?,
        "ai_parse" => {
            let text = ai::parse_response(a.get("provider").as_str(), a.get("body").as_str())?;
            match a.get("task").as_str() {
                "suggest" => Json::obj([("options", strs(ai::parse_options(&text)))]),
                "check" => Json::obj([("findings", Json::Arr(ai::parse_findings(&text)))]),
                _ => Json::obj([("text", Json::Str(text))]),
            }
        }
        "sync_merge" => {
            use crate::sync::{list_from_json as l, list_to_json as t, merge};
            t(&merge(&l(a.get("base")), &l(a.get("ours")), &l(a.get("theirs"))))
        }
        "relay" => Json::parse(&relay_rpc(&a.to_string()))?,
        "relay_host" => {
            let bound = relay_host(&format!("0.0.0.0:{}", a.get("port").as_f64().max(1024.0) as u16))?;
            Json::str(format!("{}:{}", lan_ip(), bound.rsplit(':').next().unwrap_or("7878")))
        }
        other => return Err(format!("unknown call: {other}")),
    })
}

pub fn call(name: &str, args: &str) -> String {
    let result = Json::parse(if args.trim().is_empty() { "{}" } else { args }).and_then(|a| run(name, &a));
    match result {
        Ok(d) => Json::obj([("ok", Json::Bool(true)), ("data", d)]),
        Err(e) => Json::obj([("ok", Json::Bool(false)), ("error", Json::Str(e))]),
    }
    .to_string()
}
