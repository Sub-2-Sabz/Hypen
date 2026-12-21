//! HyPen core: every non-visual feature, with zero external dependencies.
//! The UI talks to it through [`api::call`] (JSON in, JSON out).
pub mod ai;
pub mod analyze;
pub mod api;
pub mod doc;
pub mod export;
pub mod format;
pub mod html;
pub mod http;
pub mod import;
pub mod style;
pub mod json;
pub mod relay;
pub mod spell;
pub mod store;
pub mod sync;
pub mod util;
