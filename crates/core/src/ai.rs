//! AI assistant plumbing: builds provider requests and parses replies.
//! The app shell or browser performs the HTTP call, so no networking lives here.
use crate::json::Json;

fn s(j: &Json, k: &str) -> String {
    j.get(k).as_str().trim().to_string()
}

const VOICE: &str = "You are HyPen, a sharp, unobtrusive co-writer for novelists. Protect the author's voice. Never lecture. \
Ground rules: the manuscript and the 'Book facts' below are the truth. Never invent plot facts, names or backstory that are not in the material you were given; \
if something is unknown, say so or ask one short question instead of assuming. Always follow the book's tense, point of view and spelling dialect exactly.";

/// Formatting + action protocol appended to chat-like tasks. The UI renders a small markdown subset.
const FORMAT_RULES: &str = "\n\nHow your reply is displayed: a small markdown subset is rendered: **bold**, *italic*, `code`, '## ' headings, '- ' bullets, '1. ' numbered lists, '> ' quotes, '---' rules and pipe tables. \
Callouts start a line with '!tip ', '!idea ' or '!warn '. Use them sparingly. Never use HTML, nested bullets or emoji walls. Keep replies short; use a list or table only when it helps. \
Show text meant to go into the manuscript inside a '> ' quote block so the writer can tell it apart. \
End with at most one fenced block: ```hypen-chips with a JSON array of up to 3 short follow-up replies the writer might tap (only when useful).";

fn actions_rules(mode: &str, library: bool) -> String {
    match mode {
        "ask" | "auto" => format!(
            "\n\nYou may change the manuscript, but only when the writer asked for an edit, a fix or new content. Put changes in ONE fenced block named hypen-actions holding a JSON array, after your explanation. \
Action shapes (chapter is the exact chapter title; 'find' must be copied exactly from the text, short but unique):\n\
{{\"type\":\"replace\",\"chapter\":\"...\",\"find\":\"...\",\"with\":\"...\",\"why\":\"...\"}}\n\
{{\"type\":\"insert_after\",\"chapter\":\"...\",\"find\":\"anchor text\",\"text\":\"...\"}}\n\
{{\"type\":\"append\",\"chapter\":\"...\",\"text\":\"...\"}}\n\
{{\"type\":\"new_chapter\",\"title\":\"...\",\"text\":\"...\",\"after\":\"chapter title or empty\"}}\n\
{{\"type\":\"details\",\"synopsis\":\"...\",\"genres\":[\"...\"],\"tense\":\"past|present\",\"pov\":\"first|second|third\"}}{}\
Make the smallest edit that does the job and keep the author's voice and tense. Never put actions in the block unless the writer asked.{}",
            if library { "\n{\"type\":\"new_book\",\"title\":\"...\",\"genres\":[\"...\"],\"synopsis\":\"...\",\"tense\":\"past\",\"pov\":\"third\",\"chapters\":[{\"title\":\"...\",\"summary\":\"...\"}]}\nFor an action on an existing book add \"book\":\"exact book title\"." } else { "" },
            if mode == "auto" { " The writer has allowed direct edits, so they are applied immediately; be careful and precise." } else { " The writer will review each change before it is applied." }
        ),
        _ => "\n\nYou cannot edit the manuscript from this chat right now. If the writer wants a direct edit, give them the text to copy and mention they can allow editing in Settings.".to_string(),
    }
}

/// Everything the model must treat as fixed: book facts, writing style, author preferences, bible, outline.
fn context(p: &Json) -> String {
    let mut ctx = String::new();
    let meta = s(p, "meta");
    if !meta.is_empty() { ctx.push_str(&format!("\n\nBook facts:\n{meta}")); }
    let style = s(p, "style");
    if !style.is_empty() { ctx.push_str(&format!("\n\nWriting style (follow exactly):\n{style}")); }
    let persona = s(p, "persona");
    if !persona.is_empty() { ctx.push_str(&format!("\n\nAbout the writer and how they want you to work:\n{persona}")); }
    if !style.is_empty() { ctx.push_str(THOUGHT_RULES); }
    let bible = s(p, "bible");
    if !bible.is_empty() { ctx.push_str(&format!("\n\nStory bible:\n{bible}")); }
    let outline = s(p, "outline");
    if !outline.is_empty() { ctx.push_str(&format!("\n\nPlanned outline:\n{outline}")); }
    let voice = s(p, "voice");
    if !voice.is_empty() { ctx.push_str(&format!("\n\nThe author's voice:\n{voice}")); }
    let memory = s(p, "memory");
    if !memory.is_empty() {
        ctx.push_str(&format!("\n\nThe whole book so far, chapter by chapter (you can see EVERY chapter through these summaries, not just the one being edited; trust them for earlier events, names, places and promises):\n{memory}"));
    }
    let related = s(p, "related");
    if !related.is_empty() {
        ctx.push_str(&format!("\n\nPassages from other chapters that look relevant to the text being written (exact wording; use them to stay consistent):\n{related}"));
    }
    ctx
}

/// Italic text reaches the model as *asterisks*. In a third-person book, first-person italics are a character's thoughts.
pub const THOUGHT_RULES: &str = "\n\nItalics: in the manuscript you receive, italic text is shown between *asterisks*. In a story told in third person, an italic passage written in the first person (for example *I can't do this.*) is a character's DIRECT THOUGHT. That is deliberate style, not an error. \
Never report it as a point-of-view or tense problem, never rewrite it into third person or past tense, never remove its asterisks, and never treat it as something the character said aloud. Direct thoughts are normally first person and present tense, while the narration around them keeps the book's own tense and person. \
When you write a thought yourself, put it between *asterisks* the same way. Use asterisks for nothing else and never use other markdown.";

/// Added when the exact text being edited is itself an italic thought.
const THOUGHT_NOTE: &str = "\n\nThe text you are given is an italic direct thought of a character. Keep it a first-person thought in present tense, do not convert it to narration, and keep any asterisks.";

/// Keep only the text near the caret so live calls stay fast and cheap.
pub fn window(text: &str, max_chars: usize) -> String {
    let n = text.chars().count();
    if n <= max_chars {
        return text.to_string();
    }
    text.chars().skip(n - max_chars).collect()
}

/// Rules for any request that carries photos. Fictional characters may be named, real people never.
const IMAGE_RULES: &str = "\n\nThe writer attached reference images. If an image shows a drawn, animated, game or otherwise fictional character you recognise, you may name them. \
If an image shows a real person, never say or guess who they are and never compare them to a named real person; describe only what is visible: face shape, hair, eyes, build, clothing, expression and style. \
Treat the images as inspiration for an original character.";

/// The shape of a character sheet, shared by the visualizer and the character chat.
const SHEET_SHAPE: &str = "{\"name\":\"\",\"role\":\"\",\"age\":\"\",\"tagline\":\"one line that captures them\",\
\"look\":{\"face\":\"\",\"hair\":\"\",\"eyes\":\"\",\"build\":\"\",\"height\":\"\",\"skin\":\"\",\"style\":\"clothes and accessories\",\"marks\":\"scars, freckles, anything distinctive\"},\
\"personality\":{\"traits\":[\"5 to 7 single words or short phrases\"],\"scores\":{\"warmth\":0,\"courage\":0,\"humour\":0,\"discipline\":0,\"curiosity\":0},\"values\":\"\",\"flaws\":\"\",\"fears\":\"\",\"habits\":\"\",\"voice\":\"how they speak\",\"quirks\":\"\"},\
\"story\":{\"backstory\":\"\",\"goals\":\"\",\"secrets\":\"\",\"arc\":\"\"},\"relations\":[{\"name\":\"\",\"bond\":\"\"}],\
\"lines\":[\"3 to 5 ready-to-use sentences that introduce them on the page, in the book's tense, point of view and spelling\"],\"dialogue\":[\"3 sample lines in their own voice\"]}";

/// Image attachments in `payload.images` as (mime, base64) pairs. Only data URLs are accepted.
fn images(p: &Json) -> Vec<(String, String)> {
    p.get("images")
        .as_arr()
        .iter()
        .filter_map(|v| {
            let rest = v.as_str().strip_prefix("data:")?;
            let (meta, data) = rest.split_once(',')?;
            let mime = meta.strip_suffix(";base64")?;
            if !mime.starts_with("image/") || data.is_empty() || data.len() > 6_000_000 {
                return None;
            }
            Some((mime.to_string(), data.to_string()))
        })
        .take(4)
        .collect()
}

fn thought_note(p: &Json) -> &'static str {
    if matches!(p.get("thought"), Json::Bool(true)) { THOUGHT_NOTE } else { "" }
}

fn prompt(task: &str, p: &Json) -> (String, Vec<(String, String)>, u32) {
    let ctx = context(p);
    let before = window(p.get("before").as_str(), 3000);
    match task {
        "suggest" => (
            format!("{VOICE} Continue the passage with three different short options (each at most 25 words) that match the voice, tense and POV. Reply with JSON only: {{\"options\":[\"...\",\"...\",\"...\"]}}.{ctx}"),
            vec![("user".into(), format!("Passage so far:\n{before}"))],
            220,
        ),
        "ghost" => {
            let (cap, tokens) = match s(p, "length").as_str() { "short" => (12, 48), "long" => (60, 190), _ => (30, 96) };
            let avoid = s(p, "avoid");
            (
                format!("{VOICE} Continue the passage from exactly where it stops. Reply with only the continuation: at most {cap} words, finishing the current sentence{}. Match voice, tense and point of view. No quotation marks around it, no commentary, never repeat the last words. If the passage stops mid-word, finish the word first.{ctx}{}",
                    if cap > 12 { " and at most one more" } else { "" },
                    if avoid.is_empty() { String::new() } else { format!("\nThe writer rejected this continuation, so go in a clearly different direction: {avoid}") }),
                vec![("user".into(), format!("Passage so far:\n{before}"))],
                tokens,
            )
        }
        "details" => (
            format!("{VOICE} You are cataloguing a web novel from excerpts. Reply with JSON only, no commentary, in exactly this shape: \
{{\"synopsis\":\"a 2 to 4 sentence back-cover blurb in present tense that hooks a reader and does not spoil the ending\",\"genres\":[\"up to 4, chosen only from the allowed genres\"],\"tags\":[\"up to 8, chosen only from the allowed tags\"],\"warnings\":[\"only warnings the excerpts clearly justify, from the allowed warnings\"],\"tense\":\"past or present\",\"pov\":\"first, second or third\",\"titles\":[\"up to 3 alternative title ideas\"]}}. \
Use only what the excerpts show; never invent characters or plot. If the writer already has a synopsis, improve it instead of starting over.\n\nAllowed genres: {}\nAllowed tags: {}\nAllowed warnings: {}{ctx}",
                s(p, "genres"), s(p, "tags"), s(p, "warnings")),
            vec![("user".into(), format!("Existing synopsis: {}\n\nExcerpts from the book:\n{}", if s(p, "synopsis").is_empty() { "(none)".to_string() } else { s(p, "synopsis") }, window(p.get("earlier").as_str(), 9000)))],
            600,
        ),
        "cast" => (
            format!("{VOICE} You are listing the characters of a novel from excerpts and notes. Reply with JSON only: an array of up to 12 objects \
{{\"name\":\"\",\"role\":\"protagonist, antagonist, supporting or minor\",\"summary\":\"one sentence taken from the text\",\"look\":\"physical details the text states, or an empty string\"}}. \
Include only people who appear or are named in the text. Skip anyone under 'Already listed'. Never invent anything the text does not say.{ctx}"),
            vec![("user".into(), format!("Already listed: {}\n\nExcerpts:\n{}", if s(p, "known").is_empty() { "(nobody)".to_string() } else { s(p, "known") }, window(p.get("earlier").as_str(), 9000)))],
            900,
        ),
        "likeness" => {
            let imgs = if images(p).is_empty() { "" } else { IMAGE_RULES };
            (
                format!("{VOICE} A novelist is picturing a character. Suggest up to 6 well known characters (anime, manga, games, novels, films, shows) the description brings to mind. \
Suggest real public figures only when the writer named or asked for real people. Reply with JSON only: an array of {{\"name\":\"\",\"from\":\"series or film title, or the profession for a real person\",\"kind\":\"fictional or real\",\"why\":\"under 14 words on the resemblance\"}}. \
Best match first. Use each character's most common English name.{imgs}{ctx}"),
                vec![("user".into(), format!("Description: {}\nWhat the writer wants: {}", s(p, "description"), if s(p, "wishes").is_empty() { "a good match".to_string() } else { s(p, "wishes") }))],
                500,
            )
        }
        "visualize" => {
            let imgs = if images(p).is_empty() { "" } else { IMAGE_RULES };
            (
                format!("{VOICE} Build a character sheet the writer can use to picture and write one character. Reply with JSON only, in exactly this shape (fill every field, use empty strings for what you cannot know): {SHEET_SHAPE}\n\
Rules: use the reference only to understand the look and temperament the writer wants; write everything in your own words and never quote its source. Keep the writer's wishes and anything already on the sheet unless they ask to change it. \
Score each trait 0 to 100. Do not invent plot events that contradict the book facts. Mention in 'marks' one or two signature details the writer could change to keep the character their own.{imgs}{ctx}"),
                vec![("user".into(), format!("Character name: {}\nReference: {}\nAbout the reference: {}\nWhat the writer wants: {}\nMentions in the manuscript (these are facts, keep them): {}\nCurrent sheet (may be empty): {}",
                    s(p, "name"), s(p, "ref_name"), window(p.get("ref_blurb").as_str(), 1200), if s(p, "wishes").is_empty() { "use your judgment".to_string() } else { s(p, "wishes") }, if s(p, "seen").is_empty() { "(none yet)".to_string() } else { window(p.get("seen").as_str(), 1800) }, window(p.get("sheet").as_str(), 2500)))],
                1500,
            )
        }
        "fix" => (
            format!("{VOICE} Correct spelling, grammar and punctuation without changing style or meaning. If nothing needs fixing, reply with the text unchanged. Reply with only the text.{ctx}{}", thought_note(p)),
            vec![("user".into(), if s(p, "before").is_empty() { s(p, "text") } else { format!("Context before (do not repeat it):\n{}\n\nText to correct:\n{}", window(&s(p, "before"), 600), s(p, "text")) })],
            1200,
        ),
        "rewrite" => (
            format!("{VOICE} Rewrite the selected text following the instruction. Keep names and facts. Reply with only the rewritten text.{ctx}{}", thought_note(p)),
            vec![("user".into(), format!("Instruction: {}\n\nContext before:\n{}\n\nSelected text:\n{}", s(p, "instruction"), window(&before, 800), p.get("selection").as_str()))],
            1200,
        ),
        "check" => (
            format!("{VOICE} Act as a continuity editor. Find plot holes, contradictions with the story bible or earlier text, timeline errors, impossible knowledge, and character inconsistencies in the new text. Only report real problems you can quote. The quote must be copied word for word from the new text; if you cannot quote it, do not report it. Check names, ages, eye and hair colour, injuries, who knows what, time of day and season, distances and the Facts lines in the chapter summaries. Prefer fewer, certain findings over many guesses. Reply with JSON only: an array of {{\"level\":\"error|warn|info\",\"kind\":\"plot_hole|continuity|timeline|character|logic\",\"msg\":\"short explanation\",\"quote\":\"exact short quote from the new text\",\"fix\":\"optional suggestion\"}}. Reply [] if nothing is wrong.{ctx}\n\nOutline:\n{}", s(p, "outline")),
            vec![("user".into(), format!("Earlier text (summary or excerpt):\n{}\n\nNew text to check:\n{}", s(p, "earlier"), p.get("text").as_str()))],
            900,
        ),
        "summarize" => (
            format!("{VOICE} You keep the author's continuity notes. Summarize the chapter in 3 to 6 plain sentences, in the book's own tense. Cover what happens, who is present and where, what changes or is decided, what is revealed or promised, and any thread left open. Name people and places exactly as written. No opinions, no markdown, no preamble. Then add one final line that starts with `Facts:` and lists the established details a continuity editor must remember, as short items separated by semicolons: names and ages, appearance, injuries, objects and who holds them, places, rules of the world, who knows which secret, promises and deadlines. Only facts stated in the chapter.{}", if s(p, "style").is_empty() { String::new() } else { format!("\n\nWriting style:\n{}", s(p, "style")) }),
            vec![("user".into(), format!("Chapter: {}\n\n{}", s(p, "title"), window(&s(p, "text"), 14000)))],
            560,
        ),
        "words" => (
            format!("{VOICE} The writer wants better word choices. Give 8 alternatives for the target word that fit the sentence's tense, tone and register, best first. One per line in the form `word - 3 to 6 word nuance`. No numbering, no intro, no extra text.{ctx}"),
            vec![("user".into(), format!("Target word: {}\nSentence: {}\nWhat they want: {}", s(p, "word"), s(p, "sentence"), if s(p, "want").is_empty() { "a stronger, more precise word".to_string() } else { s(p, "want") }))],
            320,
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
            let mode = if s(p, "edit_mode").is_empty() { "off".to_string() } else { s(p, "edit_mode") };
            if task == "brainstorm" {
                let library = window(p.get("library").as_str(), 14000);
                let sys = format!(
                    "{VOICE} You are the writer's brainstorming partner across their whole library. You can see every book below. Help them plan new books, find problems in existing ones, answer questions about their stories, compare projects and decide what to write next. \
When asked about a book, use only what the library overview shows; if you need more detail than it gives, say which chapter you need and ask the writer to open it or to focus that book. Be concrete and brief.{ctx}\n\nLibrary:\n{library}{}{}",
                    FORMAT_RULES, actions_rules(&mode, true)
                );
                return (sys, msgs, 1400);
            }
            if task == "charchat" {
                let imgs = if images(p).is_empty() { "" } else { IMAGE_RULES };
                let sys = format!(
                    "{VOICE} You are helping the writer design one character: {}. Talk like a story editor with a good eye. Describe looks and personality in concrete, writable detail and offer sentences they can paste into the manuscript, in a '> ' quote, in the book's tense and point of view. \
Below is the character's current sheet and the reference photos they chose. When the writer asks to change or add to the sheet, end your reply with ONE fenced block ```hypen-sheet holding a JSON object of only the changed fields, keyed by path, for example {{\"look.hair\":\"...\",\"personality.traits\":[\"...\"],\"relations\":[{{\"name\":\"\",\"bond\":\"\"}}]}}. \
Allowed paths: role, age, tagline, look.face, look.hair, look.eyes, look.build, look.height, look.skin, look.style, look.marks, personality.traits, personality.values, personality.flaws, personality.fears, personality.habits, personality.voice, personality.quirks, story.backstory, story.goals, story.secrets, story.arc, relations, lines, dialogue. \
Never claim to have changed the sheet unless you include the block.{imgs}{ctx}\n\nCharacter sheet:\n{}\n\nReference photos chosen: {}{}{}",
                    s(p, "name"), window(p.get("sheet").as_str(), 3500), s(p, "refs"), FORMAT_RULES, "");
                return (sys, msgs, 1400);
            }
            let cur = s(p, "before");
            let earlier = window(p.get("earlier").as_str(), 6000);
            let ctx = if earlier.is_empty() { ctx } else { format!("{ctx}\n\nThe book so far (excerpts per chapter):\n{earlier}") };
            let sys = format!("{VOICE} Answer as a writing partner: brainstorm, plan, critique, or draft when asked. Be concrete and brief.{ctx}{}{}{}",
                if cur.is_empty() { String::new() } else { format!("\n\nCurrent chapter (end):\n{}", window(&cur, 2500)) }, FORMAT_RULES, actions_rules(&mode, false));
            (sys, msgs, 1400)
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
    let imgs = images(payload);
    let last_user = msgs.iter().rposition(|m| m.0 == "user");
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
                (
                    "messages",
                    Json::Arr(
                        msgs.iter()
                            .enumerate()
                            .map(|(i, (r, c))| {
                                if Some(i) == last_user && !imgs.is_empty() {
                                    let mut parts: Vec<Json> = imgs
                                        .iter()
                                        .map(|(m, d)| Json::obj([("type", Json::str("image")), ("source", Json::obj([("type", Json::str("base64")), ("media_type", Json::str(m.clone())), ("data", Json::str(d.clone()))]))]))
                                        .collect();
                                    parts.push(Json::obj([("type", Json::str("text")), ("text", Json::str(c.clone()))]));
                                    Json::obj([("role", Json::str(r.clone())), ("content", Json::Arr(parts))])
                                } else {
                                    Json::obj([("role", Json::str(r.clone())), ("content", Json::str(c.clone()))])
                                }
                            })
                            .collect(),
                    ),
                ),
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
                            .enumerate()
                            .map(|(i, (r, c))| {
                                let mut parts = vec![Json::obj([("text", Json::str(c.clone()))])];
                                if Some(i) == last_user {
                                    parts.extend(imgs.iter().map(|(m, d)| Json::obj([("inline_data", Json::obj([("mime_type", Json::str(m.clone())), ("data", Json::str(d.clone()))]))])));
                                }
                                Json::obj([("role", Json::str(if r == "assistant" { "model" } else { "user" })), ("parts", Json::Arr(parts))])
                            })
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
            all.extend(msgs.iter().enumerate().map(|(i, (r, c))| {
                if Some(i) == last_user && !imgs.is_empty() {
                    let mut parts = vec![Json::obj([("type", Json::str("text")), ("text", Json::str(c.clone()))])];
                    parts.extend(imgs.iter().map(|(m, d)| Json::obj([("type", Json::str("image_url")), ("image_url", Json::obj([("url", Json::str(format!("data:{m};base64,{d}")))]))])));
                    Json::obj([("role", Json::str(r.clone())), ("content", Json::Arr(parts))])
                } else {
                    Json::obj([("role", Json::str(r.clone())), ("content", Json::str(c.clone()))])
                }
            }));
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
