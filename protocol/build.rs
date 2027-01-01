//! Generates the Rust types from the same proto sources as the TypeScript package, on every build.

use std::error::Error;

use prost_build::Config;
use protox::prost::Message;

const PACKAGES: [&str; 2] = [".lf.a2a.v1", ".xshell.dsh.v1"];

fn main() -> Result<(), Box<dyn Error>> {
    println!("cargo::rerun-if-changed=proto");

    let mut files = protox::compile(["a2a.proto", "dsh.proto"], ["proto"])?;
    // Google's API annotations describe A2A's HTTP routes, which nothing is generated from: the server writes its own.
    files.file.retain(|file| file.package() != "google.api");

    // Proto JSON is what goes on the wire: field names in camelCase, enums by name.
    let descriptors = files.encode_to_vec();
    Config::new()
        .extern_path(".google.protobuf", "::pbjson_types")
        .compile_well_known_types()
        .compile_fds(files)?;
    pbjson_build::Builder::new()
        .register_descriptors(&descriptors)?
        .build(&PACKAGES)?;
    Ok(())
}
