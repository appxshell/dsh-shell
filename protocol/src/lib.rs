//! The DSH protocol's types, generated from `proto/`: A2A v1.0's data model and what DSH adds to it. They read and
//! write proto JSON through serde. The TypeScript package in this folder is generated from the same sources.

/// A2A v1.0's data model (`lf.a2a.v1`).
pub use generated::lf::a2a::v1 as a2a;
/// What DSH adds to A2A (`xshell.dsh.v1`).
pub use generated::xshell::dsh::v1 as dsh;

/// Modules named as the proto packages are, because that is how the generated types of one refer to the other's.
#[allow(clippy::all, clippy::pedantic, reason = "generated code")]
mod generated {
    pub mod lf {
        pub mod a2a {
            pub mod v1 {
                include!(concat!(env!("OUT_DIR"), "/lf.a2a.v1.rs"));
                include!(concat!(env!("OUT_DIR"), "/lf.a2a.v1.serde.rs"));
            }
        }
    }
    pub mod xshell {
        pub mod dsh {
            pub mod v1 {
                include!(concat!(env!("OUT_DIR"), "/xshell.dsh.v1.rs"));
                include!(concat!(env!("OUT_DIR"), "/xshell.dsh.v1.serde.rs"));
            }
        }
    }
}

/// The DSH protocol version this package describes.
pub const DSH_VERSION: &str = "v1";
/// The A2A version whose data model the DSH protocol follows.
pub const A2A_VERSION: &str = "1.0";
/// The name of the DSH protocol among those that link carries.
pub const LINK_PROTOCOL: &str = "xshell/dsh/1";
