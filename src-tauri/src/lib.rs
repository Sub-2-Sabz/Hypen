//! Native shell. All logic lives in `hypen-core`; this file only exposes it to the UI.

/// The UI's single door into Rust. Runs on a worker thread so the UI never blocks.
#[tauri::command]
async fn core_call(name: String, args: String) -> Result<String, String> {
    Ok(hypen_core::api::call(&name, &args))
}

/// What kind of install this is, so the updater can pick the right download. Plain JSON built by hand.
#[tauri::command]
fn update_env() -> String {
    let appimage = std::env::var("APPIMAGE").ok().is_some_and(|p| std::path::Path::new(&p).exists());
    let pkg = if !cfg!(target_os = "linux") {
        ""
    } else if std::path::Path::new("/usr/bin/dpkg").exists() {
        "deb"
    } else if std::path::Path::new("/usr/bin/rpm").exists() {
        "rpm"
    } else {
        ""
    };
    format!("{{\"os\":\"{}\",\"appimage\":{},\"pkg\":\"{}\"}}", std::env::consts::OS, appimage, pkg)
}

/// Starts a downloaded update. Windows: runs the installer. Linux: swaps a running AppImage in place and restarts,
/// or hands .deb/.rpm files to the system installer. The app quits when the new version is starting.
#[tauri::command]
#[allow(unused_variables, unreachable_code)]
fn run_update(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let p = std::path::PathBuf::from(&path);
    if !p.is_file() {
        return Err("The downloaded update file is missing.".into());
    }
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    #[cfg(target_os = "windows")]
    {
        let started = if ext == "msi" {
            std::process::Command::new("msiexec").args(["/i", &path]).spawn()
        } else {
            std::process::Command::new("cmd").args(["/C", "start", "", &path]).spawn()
        };
        started.map_err(|e| format!("Could not start the installer: {e}"))?;
        app.exit(0);
        return Ok("installing".into());
    }
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        if ext == "appimage" {
            let running = std::env::var("APPIMAGE").ok().map(std::path::PathBuf::from).filter(|r| r.exists());
            let target = match running {
                Some(r) if r != p => {
                    let tmp = r.with_extension("update");
                    std::fs::copy(&p, &tmp).map_err(|e| format!("Could not copy the update next to the app: {e}"))?;
                    std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
                    std::fs::rename(&tmp, &r).map_err(|e| format!("Could not replace the old app: {e}"))?;
                    r
                }
                Some(r) => r,
                None => {
                    std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
                    p.clone()
                }
            };
            std::process::Command::new(&target).env_remove("APPIMAGE").env_remove("APPDIR").spawn().map_err(|e| format!("Could not start the new version: {e}"))?;
            app.exit(0);
            return Ok("restarting".into());
        }
        std::process::Command::new("xdg-open").arg(&path).spawn().map_err(|e| format!("Could not open the installer: {e}"))?;
        return Ok("opened".into());
    }
    Ok("saved".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![core_call, update_env, run_update])
        .run(tauri::generate_context!())
        .expect("error while running HyPen");
}
