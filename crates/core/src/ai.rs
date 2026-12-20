//! AI assistant plumbing: builds provider requests and parses replies.
//! The app shell or browser performs the HTTP call, so no networking lives here.
use crate::json::Json;

fn s(j: &Json, k: &str) -> String {
    j.get(k).as_str().trim().to_string()
}

const VOICE: &str = "You are HyPen, a sharp, unobtrusive co-writer for novelists. Protect the author's voice. Never lecture.";

/// Keep only the text near the caret so live calls stay fast and cheap.
pub fn window(text: &str, max_chars: usize) -> String {
    let n = text.chars().count();
    if n <= max_chars {
        return text.to_string();
    }
    text.chars().skip(n - max_chars).collect()
}

fn prompt(task: &str, p: &Json) -> (String, Vec<(String, String)>, u32) {
    let bible = s(p, "bible");
    let outline = s(p, "outline");
    let mut ctx = if bible.is_empty() { String::new() } else { format!("\n\nStory bible:\n{bible}") };
    if !outline.is_empty() {
        ctx.push_str(&format!("\n\nPlanned outline:\n{outline}"));
    }
    let before = window(p.get("before").as_str(), 3000);
    match task {
        "suggest" => (
            format!("{VOICE} Continue the passage with three different short options (each at most 25 words) that match the voice, tense and POV. Reply with JSON only: {{\"options\":[\"...\",\"...\",\"...\"]}}.{ctx}"),
            vec![("user".into(), format!("Passage so far:\n{before}"))],
            220,
        ),
        "ghost" => (
            format!("{VOICE} Continue the passage from exactly where it stops. Reply with only the continuation: at most 30 words, finishing the current sentence and at most one more. Match voice, tense and point of view. No quotation marks around it, no commentary, never repeat the last words. If the passage stops mid-word, begin with the rest of that word.{ctx}"),
            vec![("user".into(), format!("Passage so far:\n{before}"))],
            90,
        ),
        "fix" => (
            format!("{VOICE} Correct spelling, grammar and punctuation without changing style or meaning. If nothing needs fixing, reply with the text unchanged. Reply with only the text.{ctx}"),
            vec![("user".into(), s(p, "text"))],
            1200,
        ),
        "rewrite" => (
            format!("{VOICE} Rewrite the selected text following the instruction. Keep names and facts. Reply with only the rewritten text.{ctx}"),
            vec![("user".into(), format!("Instruction: {}\n\nContext before:\n{}\n\nSelected text:\n{}", s(p, "instruction"), window(&before, 800), p.get("selection").as_str()))],
            1200,
        ),
        "check" => (
            format!("{VOICE} Act as a continuity editor. Find plot holes, contradictions with the story bible or earlier text, timeline errors, impossible knowledge, and character inconsistencies in the new text. Only report real problems you can quote. Reply with JSON only: an array of {{\"level\":\"error|warn|info\",\"kind\":\"plot_hole|continuity|timeline|character|logic\",\"msg\":\"short explanation\",\"quote\":\"exact short quote from the new text\",\"fix\":\"optional suggestion\"}}. Reply [] if nothing is wrong.{ctx}\n\nOutline:\n{}", s(p, "outline")),
            vec![("user".into(), format!("Earlier text (summary or excerpt):\n{}\n\nNew text to check:\n{}", s(p, "earlier"), p.get("text").as_str()))],
            900,
        ),
        _ => {
            let mut msgs: Vec<(String, String)> = p
                .get("messages")
                .as_arr()
                .iter()
                .map(|m| (if m.get("role").as_str() == "assistant" { "assistant" } else { "user" }.to_string(), m.get("content").as_str().to_string()))
                .filter(|m| !m.1.is_empty())
                .collect();
            if msgs.is_empty() {
                msgs.push(("user".into(), "Hello".into()));
            }
            let cur = s(p, "before");
            let earlier = window(p.get("earlier").as_str(), 6000);
            let ctx = if earlier.is_empty() { ctx } else { format!("{ctx}\n\nThe book so far (excerpts per chapter):\n{earlier}") };
            let sys = format!("{VOICE} Answer as a writing partner: brainstorm, plan, critique, or draft when asked. Be concrete and brief.{ctx}{}", if cur.is_empty() { String::new() } else { format!("\n\nCurrent chapter (end):\n{}", window(&cur, 2500)) });
            (sys, msgs, 1000)
        }
    }
}

/// `cfg`: {provider: openai|anthropic|gemini, key, model, base_url}
pub fn build_request(cfg: &Json, task: &str, payload: &Json) -> Result<Json, String> {
    let provider = s(cfg, "provider");
    let key = s(cfg, "key");
    let model = s(cfg, "model");
    if model.is_empty() {
        return Err("Pick a model in Settings first.".into());
    }
    let local = s(cfg, "base_url").contains("localhost") || s(cfg, "base_url").contains("127.0.0.1") || s(cfg, "base_url").contains("192.168.");
    if key.is_empty() && !local {
        return Err("Add your API key in Settings first.".into());
    }
    let (system, msgs, default_max) = prompt(task, payload);
    let max = match payload.get("max_tokens").as_f64() as u32 {
        0 => default_max,
        n => n,
    };
    let (url, headers, body) = match provider.as_str() {
        "anthropic" => (
            "https://api.anthropic.com/v1/messages".to_string(),
            vec![("x-api-key", key), ("anthropic-version", "2023-06-01".into()), ("anthropic-dangerous-direct-browser-access", "true".into()), ("content-type", "application/json".into())],
            Json::obj([
                ("model", Json::Str(model)),
                ("max_tokens", Json::Num(max as f64)),
                ("system", Json::Str(system)),
                ("messages", Json::Arr(msgs.iter().map(|(r, c)| Json::obj([("role", Json::str(r.clone())), ("content", Json::str(c.clone()))])).collect())),
            ]),
        ),
        "gemini" => (
            format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"),
            vec![("x-goog-api-key", key), ("content-type", "application/json".into())],
            Json::obj([
                ("systemInstruction", Json::obj([("parts", Json::Arr(vec![Json::obj([("text", Json::Str(system))])]))])),
                (
                    "contents",
                    Json::Arr(
                        msgs.iter()
                            .map(|(r, c)| Json::obj([("role", Json::str(if r == "assistant" { "model" } else { "user" })), ("parts", Json::Arr(vec![Json::obj([("text", Json::str(c.clone()))])]))]))
                            .collect(),
                    ),
                ),
                ("generationConfig", Json::obj([("maxOutputTokens", Json::Num(max as f64))])),
            ]),
        ),
        "openai" | "" => {
            let base = match s(cfg, "base_url") {
                b if b.is_empty() => "https://api.openai.com/v1".to_string(),
                b => b.trim_end_matches('/').to_string(),
            };
            let limit = if base.contains("api.openai.com") { "max_completion_tokens" } else { "max_tokens" };
            let mut all = vec![Json::obj([("role", Json::str("system")), ("content", Json::Str(system))])];
            all.extend(msgs.iter().map(|(r, c)| Json::obj([("role", Json::str(r.clone())), ("content", Json::str(c.clone()))])));
            let mut h = vec![("content-type", "application/json".to_string())];
            if !key.is_empty() {
                h.push(("authorization", format!("Bearer {key}")));
            }
            (format!("{base}/chat/completions"), h, Json::obj([("model", Json::Str(model)), (limit, Json::Num(max as f64)), ("messages", Json::Arr(all))]))
        }
        other => return Err(format!("Unknown provider: {other}")),
    };
    Ok(Json::obj([
        ("url", Json::Str(url)),
        ("headers", Json::Obj(headers.into_iter().map(|(k, v)| (k.to_string(), Json::Str(v))).collect())),
        ("body", Json::Str(body.to_string())),
    ]))
}

pub fn parse_response(provider: &str, body: &str) -> Result<String, String> {
    let j = Json::parse(body).map_err(|_| format!("The AI service sent an unreadable reply: {}", body.chars().take(120).collect::<String>()))?;
    let err = j.get("error");
    if !matches!(err, Json::Null) {
        let m = if err.get("message").as_str().is_empty() { err.as_str() } else { err.get("message").as_str() };
        return Err(if m.is_empty() { "The AI service returned an error.".into() } else { m.to_string() });
    }
    let text = match provider {
        "anthropic" => j.get("content").as_arr().iter().map(|b| b.get("text").as_str()).collect::<Vec<_>>().join(""),
        "gemini" => j.get("candidates").as_arr().first().map(|c| c.get("content").get("parts").as_arr().iter().map(|p| p.get("text").as_str()).collect::<Vec<_>>().join("")).unwrap_or_default(),
        _ => {
            let c = j.get("choices").as_arr().first().map(|c| c.get("message").get("content").clone()).unwrap_or_default();
            match c {
                Json::Arr(parts) => parts.iter().map(|p| p.get("text").as_str().to_string()).collect(),
                other => other.as_str().to_string(),
            }
        }
    };
    if text.trim().is_empty() {
        return Err("The AI returned an empty reply.".into());
    }
    Ok(text)
}

/// Pull the first JSON value out of a reply that may include code fences or chatter.
pub fn extract_json(text: &str) -> Option<Json> {
    let t = text.trim();
    if let Ok(j) = Json::parse(t) {
        return Some(j);
    }
    for (open, close) in [('[', ']'), ('{', '}')] {
        let (a, b) = (t.find(open)?, t.rfind(close)?);
        if a < b {
            if let Ok(j) = Json::parse(&t[a..=b]) {
                return Some(j);
            }
        }
    }
    None
}

pub fn parse_options(text: &str) -> Vec<String> {
    let from_json = extract_json(text).map(|j| match j {
        Json::Arr(a) => a.iter().map(|x| x.as_str().to_string()).collect::<Vec<_>>(),
        j => j.get("options").as_arr().iter().map(|x| x.as_str().to_string()).collect(),
    });
    let v = from_json.filter(|v| !v.is_empty()).unwrap_or_else(|| {
        text.lines().map(|l| l.trim().trim_start_matches(|c: char| c.is_ascii_digit() || ".-*) ".contains(c)).trim().to_string()).collect()
    });
    v.into_iter().filter(|s| !s.is_empty()).take(3).collect()
}

pub fn parse_findings(text: &str) -> Vec<Json> {
    let arr = match extract_json(text) {
        Some(Json::Arr(a)) => a,
        Some(j) => j.get("findings").as_arr().to_vec(),
        None => Vec::new(),
    };
    arr.into_iter()
        .filter(|f| !f.get("msg").as_str().is_empty())
        .take(12)
        .map(|f| {
            let level = match f.get("level").as_str() {
                l @ ("error" | "warn" | "info") => l,
                _ => "warn",
            };
            Json::obj([("level", Json::str(level)), ("kind", Json::str(f.get("kind").as_str())), ("msg", Json::str(f.get("msg").as_str())), ("quote", Json::str(f.get("quote").as_str())), ("fix", Json::str(f.get("fix").as_str()))])
        })
        .collect()
}
