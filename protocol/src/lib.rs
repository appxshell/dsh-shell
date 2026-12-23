//! The DSH protocol's types, generated from `proto/`: A2A v1.0's data model and what DSH adds to it. They read and
//! write proto JSON through serde. The TypeScript package in this folder is generated from the same sources.

/// A2A v1.0's data model (`lf.a2a.v1`).
#[allow(clippy::all, clippy::pedantic, reason = "generated code")]
pub mod a2a {
    include!(concat!(env!("OUT_DIR"), "/lf.a2a.v1.rs"));
    include!(concat!(env!("OUT_DIR"), "/lf.a2a.v1.serde.rs"));
}

/// What DSH adds to A2A (`xshell.dsh.v1`).
#[allow(clippy::all, clippy::pedantic, reason = "generated code")]
pub mod dsh {
    include!(concat!(env!("OUT_DIR"), "/xshell.dsh.v1.rs"));
    include!(concat!(env!("OUT_DIR"), "/xshell.dsh.v1.serde.rs"));
}

/// The DSH protocol version this package describes.
pub const DSH_VERSION: &str = "v1";
/// The A2A version whose data model the DSH protocol follows.
pub const A2A_VERSION: &str = "1.0";
