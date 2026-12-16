//! hypen-sync: peer-to-peer collaboration, no central server.
//!
//! Devices editing the same project discover each other over mDNS (same
//! LAN -- WAN peering through a relay is a later iteration) and gossip
//! `hypen_core::Chapter::state_update()` bytes over a gossipsub topic
//! named after the project id. Each side calls `apply_update` -- CRDT
//! merge means arrival order and duplicate delivery are both fine.
//!
//! CAVEAT: this is written against the libp2p 0.53 API from memory, not
//! compiled or run anywhere in this session -- treat the swarm wiring
//! below as a strong starting point to debug against `cargo build`,
//! not as verified-working code.

use futures::StreamExt;
use hypen_core::Chapter;
use libp2p::{
    gossipsub, mdns, noise,
    swarm::{NetworkBehaviour, SwarmEvent},
    tcp, yamux, Multiaddr, SwarmBuilder,
};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;

#[derive(NetworkBehaviour)]
struct HypenBehaviour {
    gossipsub: gossipsub::Behaviour,
    mdns: mdns::tokio::Behaviour,
}

pub struct SyncSession {
    pub project_id: String,
}

/// Edits made locally, to be broadcast to peers.
pub enum LocalEvent {
    ChapterUpdated(Vec<u8>),
}

impl SyncSession {
    pub fn new(project_id: impl Into<String>) -> Self {
        Self { project_id: project_id.into() }
    }

    /// Runs until the channel closes. `chapter` receives remote updates
    /// directly; `local_rx` carries this device's own edits out to peers.
    pub async fn run(
        &self,
        chapter: Arc<Chapter>,
        mut local_rx: mpsc::Receiver<LocalEvent>,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let mut swarm = SwarmBuilder::with_new_identity()
            .with_tokio()
            .with_tcp(
                tcp::Config::default(),
                noise::Config::new,
                yamux::Config::default,
            )?
            .with_behaviour(|key| {
                let gossipsub = gossipsub::Behaviour::new(
                    gossipsub::MessageAuthenticity::Signed(key.clone()),
                    gossipsub::ConfigBuilder::default()
                        .heartbeat_interval(Duration::from_secs(5))
                        .build()
                        .expect("valid gossipsub config"),
                )
                .expect("valid gossipsub behaviour");
                let mdns = mdns::tokio::Behaviour::new(
                    mdns::Config::default(),
                    key.public().to_peer_id(),
                )
                .expect("mdns behaviour");
                Ok(HypenBehaviour { gossipsub, mdns })
            })?
            .build();

        let topic = gossipsub::IdentTopic::new(format!("hypen-project-{}", self.project_id));
        swarm.behaviour_mut().gossipsub.subscribe(&topic)?;
        swarm.listen_on("/ip4/0.0.0.0/tcp/0".parse::<Multiaddr>()?)?;

        loop {
            tokio::select! {
                Some(event) = local_rx.recv() => {
                    let LocalEvent::ChapterUpdated(bytes) = event;
                    let _ = swarm.behaviour_mut().gossipsub.publish(topic.clone(), bytes);
                }
                event = swarm.select_next_some() => {
                    match event {
                        SwarmEvent::Behaviour(HypenBehaviourEvent::Mdns(mdns::Event::Discovered(peers))) => {
                            for (peer_id, _addr) in peers {
                                swarm.behaviour_mut().gossipsub.add_explicit_peer(&peer_id);
                            }
                        }
                        SwarmEvent::Behaviour(HypenBehaviourEvent::Mdns(mdns::Event::Expired(peers))) => {
                            for (peer_id, _addr) in peers {
                                swarm.behaviour_mut().gossipsub.remove_explicit_peer(&peer_id);
                            }
                        }
                        SwarmEvent::Behaviour(HypenBehaviourEvent::Gossipsub(gossipsub::Event::Message {
                            message, ..
                        })) => {
                            chapter.apply_update(&message.data);
                        }
                        _ => {}
                    }
                }
            }
        }
    }
}
