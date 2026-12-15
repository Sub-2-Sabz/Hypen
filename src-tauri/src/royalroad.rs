//! Royal Road has no public API, so this signs in like a browser and posts the
//! same forms the site uses. Field names live in the constants below; if the
//! site changes them, that is the only place to touch.

use regex::Regex;
use reqwest::Client;
use tauri::State;
use tokio::sync::Mutex;

const BASE: &str = "https://www.royalroad.com";
const UA: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const F_TITLE: &str = "Title";
const F_CONTENT: &str = "Content";
const F_PRE: &str = "PreAuthorNotes";
const F_POST: &str = "PostAuthorNotes";
const F_TOKEN: &str = "__RequestVerificationToken";
const F_PUBLISH: (&str, &str) = ("Publish", "true");

#[derive(Default)]
pub struct RrState(pub Mutex<Option<Client>>);

fn token(html: &str) -> Option<String> {
    let a = Regex::new(r#"name="__RequestVerificationToken"[^>]*?value="([^"]+)""#).ok()?;
    if let Some(c) = a.captures(html) {
        return Some(c[1].to_string());
    }
    let b = Regex::new(r#"value="([^"]+)"[^>]*?name="__RequestVerificationToken""#).ok()?;
    b.captures(html).map(|c| c[1].to_string())
}

fn unescape(s: &str) -> String {
    s.replace("&amp;", "&").replace("&#39;", "'").replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">")
}

async fn client(state: &State<'_, RrState>) -> Result<Client, String> {
    state.0.lock().await.clone().ok_or_else(|| "Not signed in to Royal Road.".to_string())
}

#[tauri::command]
pub async fn rr_login(state: State<'_, RrState>, email: String, password: String) -> Result<(), String> {
    let c = Client::builder().cookie_store(true).user_agent(UA).build().map_err(|e| e.to_string())?;
    let page = c.get(format!("{BASE}/account/login")).send().await.map_err(|e| e.to_string())?;
    let html = page.text().await.map_err(|e| e.to_string())?;
    let tok = token(&html).ok_or("Could not read the login form (Royal Road may be showing a bot check).")?;
    let res = c
        .post(format!("{BASE}/account/login"))
        .form(&[("Email", email.as_str()), ("Password", password.as_str()), ("RememberMe", "true"), (F_TOKEN, tok.as_str())])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if res.url().path().contains("/account/login") {
        return Err("Sign-in failed. Check your email and password.".into());
    }
    *state.0.lock().await = Some(c);
    Ok(())
}

#[tauri::command]
pub async fn rr_logout(state: State<'_, RrState>) -> Result<(), String> {
    *state.0.lock().await = None;
    Ok(())
}

/// (id, title) pairs for the signed-in author's fictions.
#[tauri::command]
pub async fn rr_fictions(state: State<'_, RrState>) -> Result<Vec<(String, String)>, String> {
    let c = client(&state).await?;
    let html = c.get(format!("{BASE}/my/fictions")).send().await.map_err(|e| e.to_string())?
        .text().await.map_err(|e| e.to_string())?;
    let re = Regex::new(r#"href="/fiction/(\d+)/[^"/]*"[^>]*>\s*([^<]{2,120}?)\s*<"#).map_err(|e| e.to_string())?;
    let mut out: Vec<(String, String)> = Vec::new();
    for cap in re.captures_iter(&html) {
        let id = cap[1].to_string();
        if !out.iter().any(|(i, _)| *i == id) {
            out.push((id, unescape(&cap[2])));
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn rr_post_chapter(
    state: State<'_, RrState>,
    fiction_id: String,
    title: String,
    content: String,
    pre: String,
    post: String,
    publish: bool,
) -> Result<String, String> {
    if fiction_id.is_empty() || !fiction_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Fiction id must be a number.".into());
    }
    let c = client(&state).await?;
    let url = format!("{BASE}/fiction/chapter/new/{fiction_id}");
    let html = c.get(&url).send().await.map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())?;
    let tok = token(&html).ok_or("Could not open the new-chapter form. Is this your fiction?")?;
    let mut form: Vec<(&str, String)> = vec![
        (F_TITLE, title),
        (F_CONTENT, content),
        (F_PRE, pre),
        (F_POST, post),
        (F_TOKEN, tok),
    ];
    if publish {
        form.push((F_PUBLISH.0, F_PUBLISH.1.to_string()));
    }
    let res = c.post(&url).form(&form).send().await.map_err(|e| e.to_string())?;
    let status = res.status();
    let final_url = res.url().to_string();
    if !status.is_success() || final_url.contains("/chapter/new/") {
        return Err("Royal Road did not accept the chapter. The form fields may have changed.".into());
    }
    Ok(final_url)
}
