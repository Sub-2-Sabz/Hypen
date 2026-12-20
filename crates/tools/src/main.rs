//! hypen-tools: dev/web server, standalone relay, and a CLI for checking exports.
use hypen_core::{api, http};
use std::{env, fs, path::PathBuf, sync::Arc};

fn arg(name: &str, default: &str) -> String {
    let a: Vec<String> = env::args().collect();
    a.iter().position(|x| x == name).and_then(|i| a.get(i + 1)).cloned().unwrap_or_else(|| default.into())
}

fn mime(p: &str) -> &'static str {
    match p.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "json" | "webmanifest" => "application/json",
        _ => "application/octet-stream",
    }
}

fn main() {
    let cmd = env::args().nth(1).unwrap_or_default();
    match cmd.as_str() {
        // Serves the UI and exposes the Rust core at POST /call/<name>. This is also the web build.
        "web" => {
            let root = PathBuf::from(arg("--ui", "ui"));
            let addr = format!("{}:{}", arg("--host", "127.0.0.1"), arg("--port", "8080"));
            println!("HyPen web on http://{addr}");
            let h: http::Handler = Arc::new(move |r: http::Request| {
                if let Some(name) = r.path.strip_prefix("/call/") {
                    return http::Response::json(api::call(name, &String::from_utf8_lossy(&r.body)));
                }
                if r.path.starts_with("/rpc") {
                    return http::Response::json(api::relay_rpc(&String::from_utf8_lossy(&r.body)));
                }
                let rel = r.path.split('?').next().unwrap_or("/").trim_start_matches('/');
                let rel = if rel.is_empty() { "index.html" } else { rel };
                if rel.contains("..") {
                    return http::Response::text(404, "not found");
                }
                match fs::read(root.join(rel)) {
                    Ok(body) => http::Response { status: 200, ctype: mime(rel).into(), body },
                    Err(_) => http::Response::text(404, "not found"),
                }
            });
            http::serve(&addr, h).expect("server failed");
        }
        "relay" => {
            let addr = format!("0.0.0.0:{}", arg("--port", "7878"));
            println!("HyPen relay on {addr}  (POST /rpc)");
            let h: http::Handler = Arc::new(|r: http::Request| {
                if r.path.starts_with("/rpc") && r.method == "POST" {
                    http::Response::json(api::relay_rpc(&String::from_utf8_lossy(&r.body)))
                } else {
                    http::Response::text(200, "hypen-relay ok")
                }
            });
            http::serve(&addr, h).expect("relay failed");
        }
        // hypen-tools export book.json docx out.docx
        "export" => {
            let (src, fmt, dst) = (env::args().nth(2).unwrap_or_default(), env::args().nth(3).unwrap_or_default(), env::args().nth(4).unwrap_or_default());
            let book = fs::read_to_string(&src).expect("cannot read book json");
            let req = format!("{{\"book\":{book},\"format\":\"{fmt}\"}}");
            let out = hypen_core::json::Json::parse(&api::call("export", &req)).expect("bad reply");
            if !out.get("ok").as_bool() {
                eprintln!("{}", out.get("error").as_str());
                std::process::exit(1);
            }
            fs::write(&dst, hypen_core::util::b64_decode(out.get("data").get("b64").as_str())).expect("write failed");
            println!("wrote {dst}");
        }
        _ => println!("usage: hypen-tools web [--port 8080 --ui ui] | relay [--port 7878] | export book.json <fmt> out"),
    }
}
