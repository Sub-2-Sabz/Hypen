//! hypen-ai: bring-your-own-key AI assistant.
//!
//! HyPen never ships or stores a key of its own -- the user pastes their
//! own Gemini/OpenAI key (kept in the OS keychain on the Flutter side,
//! never synced), and this crate only ever uses the key passed in.
//! One trait, swappable providers, same shape as hypen-autocorrect's
//! `TextIssue` so the editor overlay renders both through one code path.

use async_trait::async_trait;
use hypen_core::{IssueKind, TextIssue};
use serde::Deserialize;

#[async_trait]
pub trait AiProvider: Send + Sync {
    /// Grammar/style/plot-hole pass over recent text plus a rolling
    /// summary of the story so far (kept short to save tokens).
    async fn suggest(&self, recent_text: &str, story_summary: &str) -> Vec<TextIssue>;
}

/// Same instructions for every provider: ask for strict JSON so parsing
/// is identical regardless of which model answered.
fn build_prompt(recent_text: &str, story_summary: &str) -> String {
    format!(
        "You are a fiction-writing assistant embedded in a novel editor. \
         Story so far (summary): {story_summary}\n\n\
         Recent text to check:\n---\n{recent_text}\n---\n\n\
         Return ONLY a JSON array (no prose, no markdown fences) of issues, \
         each shaped as: {{\"kind\": \"grammar\"|\"style\"|\"plot_hole\", \
         \"message\": string, \"start\": number, \"end\": number, \
         \"suggestion\": string|null}}. start/end are character offsets \
         into the recent text above. Return [] if nothing stands out. \
         Keep messages under 15 words."
    )
}

#[derive(Deserialize)]
struct RawIssue {
    kind: String,
    message: String,
    start: u32,
    end: u32,
    suggestion: Option<String>,
}

fn parse_issues(raw_json: &str) -> Vec<TextIssue> {
    // Models sometimes wrap JSON in ```json fences despite instructions --
    // strip those defensively rather than failing the whole pass.
    let cleaned = raw_json
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();

    let Ok(raw): Result<Vec<RawIssue>, _> = serde_json::from_str(cleaned) else {
        return vec![];
    };

    raw.into_iter()
        .map(|r| TextIssue {
            kind: match r.kind.as_str() {
                "grammar" => IssueKind::Grammar,
                "plot_hole" => IssueKind::PlotHole,
                _ => IssueKind::Style,
            },
            message: r.message,
            span: (r.start, r.end),
            suggestion: r.suggestion,
        })
        .collect()
}

pub struct GeminiProvider {
    api_key: String,
    client: reqwest::Client,
}

impl GeminiProvider {
    /// `api_key` is whatever the user pasted into Settings -- never a
    /// built-in or default key.
    pub fn new(api_key: impl Into<String>) -> Self {
        Self { api_key: api_key.into(), client: reqwest::Client::new() }
    }
}

#[async_trait]
impl AiProvider for GeminiProvider {
    async fn suggest(&self, recent_text: &str, story_summary: &str) -> Vec<TextIssue> {
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key={}",
            self.api_key
        );
        let body = serde_json::json!({
            "contents": [{
                "parts": [{ "text": build_prompt(recent_text, story_summary) }]
            }],
            "generationConfig": { "temperature": 0.2 }
        });

        let Ok(resp) = self.client.post(&url).json(&body).send().await else {
            return vec![];
        };
        let Ok(value): Result<serde_json::Value, _> = resp.json().await else {
            return vec![];
        };
        let text = value["candidates"][0]["content"]["parts"][0]["text"]
            .as_str()
            .unwrap_or("[]");
        parse_issues(text)
    }
}

pub struct OpenAiProvider {
    api_key: String,
    client: reqwest::Client,
}

impl OpenAiProvider {
    pub fn new(api_key: impl Into<String>) -> Self {
        Self { api_key: api_key.into(), client: reqwest::Client::new() }
    }
}

#[async_trait]
impl AiProvider for OpenAiProvider {
    async fn suggest(&self, recent_text: &str, story_summary: &str) -> Vec<TextIssue> {
        let body = serde_json::json!({
            "model": "gpt-4o-mini",
            "messages": [
                { "role": "user", "content": build_prompt(recent_text, story_summary) }
            ],
            "temperature": 0.2,
            "response_format": { "type": "json_object" }
        });

        let Ok(resp) = self
            .client
            .post("https://api.openai.com/v1/chat/completions")
            .bearer_auth(&self.api_key)
            .json(&body)
            .send()
            .await
        else {
            return vec![];
        };
        let Ok(value): Result<serde_json::Value, _> = resp.json().await else {
            return vec![];
        };
        let text = value["choices"][0]["message"]["content"].as_str().unwrap_or("[]");
        parse_issues(text)
    }
}

/// Picks a provider by name ("gemini" | "openai") with the user's key.
/// This is the one place a new provider needs to be registered.
pub fn provider_for(name: &str, api_key: impl Into<String>) -> Box<dyn AiProvider> {
    match name {
        "openai" => Box::new(OpenAiProvider::new(api_key)),
        _ => Box::new(GeminiProvider::new(api_key)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_clean_json() {
        let issues = parse_issues(
            r#"[{"kind":"grammar","message":"subject-verb mismatch","start":0,"end":5,"suggestion":"was"}]"#,
        );
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].kind, IssueKind::Grammar);
    }

    #[test]
    fn parses_fenced_json() {
        let issues = parse_issues("```json\n[]\n```");
        assert!(issues.is_empty());
    }

    #[test]
    fn invalid_json_returns_empty() {
        assert!(parse_issues("not json at all").is_empty());
    }
}
