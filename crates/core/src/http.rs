//! A tiny threaded HTTP/1.1 server (std only) for the relay and the dev/web server.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::time::Duration;

pub struct Request {
    pub method: String,
    pub path: String,
    pub body: Vec<u8>,
}

pub struct Response {
    pub status: u16,
    pub ctype: String,
    pub body: Vec<u8>,
}

impl Response {
    pub fn json(body: String) -> Response {
        Response { status: 200, ctype: "application/json".into(), body: body.into_bytes() }
    }
    pub fn text(status: u16, body: &str) -> Response {
        Response { status, ctype: "text/plain; charset=utf-8".into(), body: body.as_bytes().to_vec() }
    }
}

pub type Handler = Arc<dyn Fn(Request) -> Response + Send + Sync>;

fn handle(stream: TcpStream, h: &Handler) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(15)))?;
    let mut out = stream.try_clone()?;
    let mut rd = BufReader::new(stream.take(17 * 1024 * 1024));
    let mut line = String::new();
    rd.by_ref().take(8192).read_line(&mut line)?;
    let mut parts = line.split_whitespace();
    let (method, path) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("/").to_string());
    let mut len = 0usize;
    loop {
        let mut hl = String::new();
        if rd.by_ref().take(8192).read_line(&mut hl)? == 0 || hl.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = hl.split_once(':') {
            if k.eq_ignore_ascii_case("content-length") {
                len = v.trim().parse().unwrap_or(0);
            }
        }
    }
    let cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: content-type\r\nAccess-Control-Allow-Private-Network: true\r\n";
    if method == "OPTIONS" {
        return out.write_all(format!("HTTP/1.1 204 No Content\r\n{cors}Content-Length: 0\r\nConnection: close\r\n\r\n").as_bytes());
    }
    if len > 16 * 1024 * 1024 {
        return out.write_all(format!("HTTP/1.1 413 Payload Too Large\r\n{cors}Content-Length: 0\r\nConnection: close\r\n\r\n").as_bytes());
    }
    let mut body = vec![0u8; len];
    rd.read_exact(&mut body)?;
    let r = h(Request { method, path, body });
    let reason = match r.status {
        200 => "OK",
        404 => "Not Found",
        _ => "Error",
    };
    out.write_all(format!("HTTP/1.1 {} {reason}\r\n{cors}Content-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", r.status, r.ctype, r.body.len()).as_bytes())?;
    out.write_all(&r.body)
}

/// Bind and serve forever on the calling thread.
pub fn serve(addr: &str, h: Handler) -> std::io::Result<()> {
    let listener = TcpListener::bind(addr)?;
    for stream in listener.incoming().flatten() {
        let h = h.clone();
        std::thread::spawn(move || {
            let _ = handle(stream, &h);
        });
    }
    Ok(())
}

/// Bind now (so errors surface), serve on a background thread.
pub fn serve_background(addr: &str, h: Handler) -> std::io::Result<std::net::SocketAddr> {
    let listener = TcpListener::bind(addr)?;
    let local = listener.local_addr()?;
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let h = h.clone();
            std::thread::spawn(move || {
                let _ = handle(stream, &h);
            });
        }
    });
    Ok(local)
}
