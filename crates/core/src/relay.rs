//! Collaboration rooms. One `Relay` holds many rooms; clients poll with push/pull.
use crate::json::Json;
use crate::sync::{list_from_json, list_to_json, merge, Para};
use std::collections::{HashMap, VecDeque};
use std::time::{SystemTime, UNIX_EPOCH};

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

struct Peer {
    name: String,
    color: String,
    para: String,
    offset: f64,
    seen: u64,
}

struct Room {
    version: u64,
    title: String,
    paras: Vec<Para>,
    snaps: VecDeque<(u64, Vec<Para>)>,
    peers: HashMap<String, Peer>,
}

#[derive(Default)]
pub struct Relay {
    rooms: HashMap<String, Room>,
}

fn peers_json(room: &mut Room, me: &str) -> Json {
    let t = now();
    room.peers.retain(|_, p| t.saturating_sub(p.seen) < 20);
    Json::Arr(
        room.peers
            .iter()
            .filter(|(id, _)| id.as_str() != me)
            .map(|(id, p)| Json::obj([("id", Json::str(id.clone())), ("name", Json::str(p.name.clone())), ("color", Json::str(p.color.clone())), ("para", Json::str(p.para.clone())), ("offset", Json::Num(p.offset))]))
            .collect(),
    )
}

fn touch(room: &mut Room, req: &Json) {
    let id = req.get("client").as_str();
    if id.is_empty() {
        return;
    }
    let cur = req.get("cursor");
    let p = room.peers.entry(id.to_string()).or_insert(Peer { name: "Guest".into(), color: "#888".into(), para: String::new(), offset: 0.0, seen: 0 });
    if !req.get("name").as_str().is_empty() {
        p.name = req.get("name").as_str().chars().take(24).collect();
    }
    if !req.get("color").as_str().is_empty() {
        p.color = req.get("color").as_str().chars().take(9).collect();
    }
    if !cur.get("para").as_str().is_empty() {
        p.para = cur.get("para").as_str().to_string();
        p.offset = cur.get("offset").as_f64();
    }
    p.seen = now();
}

impl Relay {
    pub fn handle(&mut self, req: &Json) -> Json {
        let err = |m: &str| Json::obj([("ok", Json::Bool(false)), ("error", Json::str(m))]);
        let id: String = req.get("room").as_str().chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(64).collect();
        if id.len() < 6 {
            return err("Room codes need at least 6 characters.");
        }
        let op = req.get("op").as_str();
        if op == "join" && !self.rooms.contains_key(&id) {
            if self.rooms.len() >= 500 {
                return err("This relay is full.");
            }
            let paras = list_from_json(req.get("paras"));
            self.rooms.insert(id.clone(), Room { version: 1, title: req.get("title").as_str().to_string(), snaps: VecDeque::from([(1, paras.clone())]), paras, peers: HashMap::new() });
        }
        let Some(room) = self.rooms.get_mut(&id) else {
            return err("Room not found. Check the code, or ask the host to start sharing.");
        };
        touch(room, req);
        let me = req.get("client").as_str().to_string();
        let state = |room: &mut Room, full: bool| {
            Json::obj([
                ("ok", Json::Bool(true)),
                ("version", Json::Num(room.version as f64)),
                ("title", Json::str(room.title.clone())),
                ("paras", if full { list_to_json(&room.paras) } else { Json::Null }),
                ("peers", peers_json(room, &me)),
            ])
        };
        match op {
            "join" => state(room, true),
            "pull" => {
                let since = req.get("since").as_f64() as u64;
                state(room, room.version > since)
            }
            "push" => {
                let theirs = list_from_json(req.get("paras"));
                if theirs.len() > 20_000 {
                    return err("Document too large to sync.");
                }
                let base_v = req.get("base").as_f64() as u64;
                let merged = match room.snaps.iter().find(|s| s.0 == base_v) {
                    Some((_, base)) => merge(base, &room.paras, &theirs),
                    None => merge(&room.paras, &room.paras, &theirs),
                };
                if merged != room.paras {
                    room.paras = merged;
                    room.version += 1;
                    room.snaps.push_back((room.version, room.paras.clone()));
                    while room.snaps.len() > 40 {
                        room.snaps.pop_front();
                    }
                }
                state(room, true)
            }
            "leave" => {
                room.peers.remove(&me);
                Json::obj([("ok", Json::Bool(true))])
            }
            _ => err("Unknown operation."),
        }
    }
}
