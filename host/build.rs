//! Puts our plugin for dsh into the host, built from what is in `plugin/` now, and with it the versions of dsh and Node.js
//! that it runs on. So whatever holds a host brings the plugin that goes with it, and no registry has to have it.

use std::{env, fs, path::Path, process::Command};

use serde_json::Value;

/// What `plugin/package.json` publishes, `lib/` aside, which is built here.
const AS_THEY_ARE: [&str; 2] = ["package.json", "cordis.patch.yml"];
const BUILT: [&str; 2] = ["lib/index.js", "lib/leading/index.js"];

fn main() {
    // Not `canonicalize`: on Windows it gives a form of the path that few programs take.
    let host = env::var("CARGO_MANIFEST_DIR").expect("cargo sets it");
    let root = Path::new(&host).parent().expect("it is in the repository");
    let plugin = root.join("plugin");
    for path in [
        "plugin/src",
        "plugin/package.json",
        "plugin/cordis.patch.yml",
        "protocol/gen",
        "protocol/src",
        "bun.lock",
    ] {
        println!("cargo::rerun-if-changed={}", root.join(path).display());
    }

    let out = env::var("OUT_DIR").expect("cargo sets it");
    let out = Path::new(&out);
    let built = Command::new("bun")
        .args(["run", "build", "--outdir"])
        .arg(out.join("lib"))
        .current_dir(&plugin)
        .output()
        .expect("the plugin is built with Bun, which isn't in PATH");
    assert!(
        built.status.success(),
        "the plugin doesn't build; has `bun install` run?\n{}",
        String::from_utf8_lossy(&built.stderr)
    );

    let files = AS_THEY_ARE
        .map(|name| (name, plugin.join(name)))
        .into_iter()
        .chain(BUILT.map(|name| (name, out.join(name))))
        .map(|(name, path)| format!("({name:?}, include_str!({path:?})),"))
        .collect::<String>();
    let dsh = engine(&plugin, "dsh");
    let node = engine(&root.join("node_modules/@deepseek-ai/dsh"), "node");
    let source = format!(
        "pub(super) const FILES: &[(&str, &str)] = &[{files}];\n\
         pub(super) const DSH: &str = {dsh:?};\n\
         pub(super) const NODE: &str = {node:?};\n"
    );
    fs::write(out.join("plugin.rs"), source).expect("cargo made the folder");
}

/// What a package needs to run, by its manifest.
fn engine(package: &Path, name: &str) -> String {
    let manifest = package.join("package.json");
    let text =
        fs::read(&manifest).unwrap_or_else(|error| panic!("{}: {error}", manifest.display()));
    let manifest: Value = serde_json::from_slice(&text).expect("a manifest is JSON");
    let version = manifest["engines"][name].as_str();
    version.expect("it says what it needs").into()
}
