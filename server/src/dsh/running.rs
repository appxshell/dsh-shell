//! Finds a dsh that someone else started, and signs in to it. Our plugin makes both possible: while dsh runs, a file in
//! dsh's folder says where it answers and holds the secret that opens it. The other side is
//! `plugin/src/sign-in/index.ts`.

use std::{
    env, io,
    path::{Path, PathBuf},
    time::Duration,
};

use hmac::{Hmac, KeyInit, Mac};
use reqwest::{Client, Url, header::HeaderValue};
use serde::Deserialize;
use sha2::Sha256;
use tokio::{fs, time::timeout};

use super::{DshError, address::is_local};

const FOLDER: &str = "state/dsh-shell/running";
const PROOF_PATH: &str = "dsh-shell/proof";
const COOKIE: &str = "dsh-shell-server";
const PROOF_WITHIN: Duration = Duration::from_secs(5);

/// dsh's folder, found the way dsh finds it: `DSH_HOME`, otherwise `.dsh` in the person's own folder. `None` when the
/// system doesn't tell which folder that is.
pub fn dsh_folder() -> Option<PathBuf> {
    let Some(set) = env::var_os("DSH_HOME").filter(|set| !set.to_string_lossy().trim().is_empty())
    else {
        return Some(env::home_dir()?.join(".dsh"));
    };
    let path = PathBuf::from(set);
    match path.strip_prefix("~") {
        Ok(rest) => Some(env::home_dir()?.join(rest)),
        Err(_) => Some(path),
    }
}

/// What the plugin's file says.
#[derive(Deserialize)]
struct Running {
    origin: String,
    secret: String,
    #[serde(rename = "startedAt")]
    started_at: u64,
}

/// The dsh that runs on a folder, the latest when there are several, and the cookie that opens it.
pub(super) async fn find(http: &Client, folder: &Path) -> Result<(Url, HeaderValue), DshError> {
    let mut candidates = read(&folder.join(FOLDER)).await.unwrap_or_default();
    candidates.sort_by_key(|running| std::cmp::Reverse(running.started_at));

    for Running { origin, secret, .. } in candidates {
        let Some(origin) = origin.parse().ok().filter(is_local) else {
            continue;
        };
        // A dsh that was killed leaves its file behind, and by now anyone's program can answer at its address. It
        // mustn't get the secret, nor what the person says to dsh.
        let proven = timeout(PROOF_WITHIN, proves(http, &origin, &secret)).await;
        if !matches!(proven, Ok(Ok(true))) {
            continue;
        }
        if let Ok(mut cookie) = HeaderValue::from_str(&format!("{COOKIE}={secret}")) {
            cookie.set_sensitive(true);
            return Ok((origin, cookie));
        }
    }
    Err(DshError::NotRunning)
}

async fn read(folder: &Path) -> io::Result<Vec<Running>> {
    let mut entries = fs::read_dir(folder).await?;
    let mut found = Vec::new();
    while let Some(entry) = entries.next_entry().await? {
        // Anything else is on its way to become such a file, or gone already.
        if entry.path().extension().is_some_and(|kind| kind == "json")
            && let Ok(text) = fs::read(entry.path()).await
            && let Ok(running) = serde_json::from_slice(&text)
        {
            found.push(running);
        }
    }
    Ok(found)
}

/// Whether what answers at `origin` knows the secret, asked without telling it.
async fn proves(http: &Client, origin: &Url, secret: &str) -> Result<bool, reqwest::Error> {
    let challenge = hex(&rand::random::<[u8; 32]>());
    let expected = proof(secret, &challenge);

    let mut url = origin.join(PROOF_PATH).expect("a valid path");
    url.query_pairs_mut().append_pair("challenge", &challenge);
    let mut response = http.get(url).send().await?;
    let mut answer = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        answer.extend_from_slice(&chunk);
        if answer.len() > expected.len() {
            return Ok(false);
        }
    }
    Ok(answer == expected.as_bytes())
}

fn proof(secret: &str, challenge: &str) -> String {
    let mut mac =
        Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("HMAC takes keys of any length");
    mac.update(challenge.as_bytes());
    hex(&mac.finalize().into_bytes())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The plugin's test has the same three values.
    #[test]
    fn the_proof_is_the_one_the_plugin_gives() {
        assert_eq!(
            proof("a-secret", &"0123456789abcdef".repeat(4)),
            "d929d734ded1e228f88b25a6086753ff63de06ac2d7de4f1922118b6a7d3193d"
        );
    }
}
