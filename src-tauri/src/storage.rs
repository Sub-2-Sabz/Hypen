//! Tiny generic JSON store: collections of documents plus a small meta file
//! per document so listing never has to read the big payloads.

use serde_json::Value;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use tokio::fs;

fn name_ok(s: &str) -> Result<(), String> {
    let ok = !s.is_empty() && s.len() <= 120 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if ok { Ok(()) } else { Err(format!("invalid name: {s}")) }
}

async fn dir(app: &AppHandle, col: &str) -> Result<PathBuf, String> {
    name_ok(col)?;
    let p = app.path().app_data_dir().map_err(|e| e.to_string())?.join(col);
    fs::create_dir_all(&p).await.map_err(|e| e.to_string())?;
    Ok(p)
}

async fn write_atomic(path: PathBuf, data: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data).await.map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn store_put(app: AppHandle, col: String, id: String, value: Value, meta: Option<Value>) -> Result<(), String> {
    name_ok(&id)?;
    let d = dir(&app, &col).await?;
    let body = serde_json::to_vec(&value).map_err(|e| e.to_string())?;
    write_atomic(d.join(format!("{id}.json")), &body).await?;
    if let Some(m) = meta {
        let mb = serde_json::to_vec(&m).map_err(|e| e.to_string())?;
        write_atomic(d.join(format!("{id}.meta")), &mb).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn store_get(app: AppHandle, col: String, id: String) -> Result<Option<Value>, String> {
    name_ok(&id)?;
    let p = dir(&app, &col).await?.join(format!("{id}.json"));
    match fs::read(&p).await {
        Ok(b) => serde_json::from_slice(&b).map(Some).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub async fn store_del(app: AppHandle, col: String, id: String) -> Result<(), String> {
    name_ok(&id)?;
    let d = dir(&app, &col).await?;
    let _ = fs::remove_file(d.join(format!("{id}.json"))).await;
    let _ = fs::remove_file(d.join(format!("{id}.meta"))).await;
    Ok(())
}

/// Returns every meta record, each tagged with its id.
#[tauri::command]
pub async fn store_list(app: AppHandle, col: String) -> Result<Vec<Value>, String> {
    let d = dir(&app, &col).await?;
    let mut rd = fs::read_dir(&d).await.map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(ent) = rd.next_entry().await.map_err(|e| e.to_string())? {
        let p = ent.path();
        if p.extension().and_then(|e| e.to_str()) != Some("meta") {
            continue;
        }
        if let Ok(b) = fs::read(&p).await {
            if let Ok(mut v) = serde_json::from_slice::<Value>(&b) {
                if let (Some(o), Some(id)) = (v.as_object_mut(), p.file_stem().and_then(|s| s.to_str())) {
                    o.insert("id".into(), Value::String(id.into()));
                }
                out.push(v);
            }
        }
    }
    Ok(out)
}
