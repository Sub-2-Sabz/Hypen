//! One entry point for every provider. The key lives on the device and goes
//! straight to the provider; nothing is relayed through a HyPen server.

use serde::Deserialize;
use serde_json::{json, Value};
use std::{sync::LazyLock, time::Duration};

static HTTP: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .build()
        .expect("http client")
});

fn default_tokens() -> u32 {
    600
}

#[derive(Deserialize)]
pub struct AiReq {
    provider: String,
    model: String,
    api_key: String,
    #[serde(default)]
    base_url: String,
    #[serde(default)]
    system: String,
    user: String,
    #[serde(default = "default_tokens")]
    max_tokens: u32,
}

async fn send(rb: reqwest::RequestBuilder) -> Result<Value, String> {
    let res = rb.send().await.map_err(|e| format!("network error: {e}"))?;
    let status = res.status();
    let text = res.text().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let short: String = text.chars().take(300).collect();
        return Err(format!("{status}: {short}"));
    }
    serde_json::from_str(&text).map_err(|e| format!("bad response: {e}"))
}

#[tauri::command]
pub async fn ai_complete(req: AiReq) -> Result<String, String> {
    if req.api_key.trim().is_empty() && req.provider != "custom" {
        return Err("No API key set. Add one in Settings.".into());
    }
    let out: Option<String> = match req.provider.as_str() {
        "anthropic" => {
            let body = json!({
                "model": req.model, "max_tokens": req.max_tokens, "system": req.system,
                "messages": [{ "role": "user", "content": req.user }]
            });
            let v = send(
                HTTP.post("https://api.anthropic.com/v1/messages")
                    .header("x-api-key", &req.api_key)
                    .header("anthropic-version", "2023-06-01")
                    .json(&body),
            )
            .await?;
            v["content"][0]["text"].as_str().map(String::from)
        }
        "gemini" => {
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
                req.model
            );
            let body = json!({
                "systemInstruction": { "parts": [{ "text": req.system }] },
                "contents": [{ "role": "user", "parts": [{ "text": req.user }] }],
                "generationConfig": { "maxOutputTokens": req.max_tokens }
            });
            let v = send(HTTP.post(url).header("x-goog-api-key", &req.api_key).json(&body)).await?;
            v["candidates"][0]["content"]["parts"][0]["text"].as_str().map(String::from)
        }
        // openai, openrouter, custom: all speak the chat-completions dialect
        p => {
            let base = match (p, req.base_url.trim()) {
                (_, b) if !b.is_empty() => b.trim_end_matches('/').to_string(),
                ("openrouter", _) => "https://openrouter.ai/api/v1".into(),
                _ => "https://api.openai.com/v1".into(),
            };
            let tok_key = if p == "openai" { "max_completion_tokens" } else { "max_tokens" };
            let mut body = json!({
                "model": req.model,
                "messages": [
                    { "role": "system", "content": req.system },
                    { "role": "user", "content": req.user }
                ]
            });
            body[tok_key] = json!(req.max_tokens);
            let mut rb = HTTP.post(format!("{base}/chat/completions")).json(&body);
            if !req.api_key.is_empty() {
                rb = rb.bearer_auth(&req.api_key);
            }
            let v = send(rb).await?;
            v["choices"][0]["message"]["content"].as_str().map(String::from)
        }
    };
    out.map(|s| s.trim().to_string()).ok_or_else(|| "The model returned no text.".into())
}
