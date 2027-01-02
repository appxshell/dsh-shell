use serde_json::json;

use super::SetupError;
use crate::dsh::{Dsh, DshError};

/// What dsh knows the key of DeepSeek's own API by.
const NAME: &str = "DEEPSEEK_API_KEY";
/// dsh's part that asks an address which models it has. It is the one that can be told which key to ask with.
const ASKS: &str = "llm-pi-ai";

/// Tries a model key with DeepSeek, which costs nothing, and gives it to dsh, which keeps it with its other credentials.
/// dsh takes any text for a key, and a wrong one would show only in the middle of the first conversation.
pub(crate) async fn keep(dsh: &Dsh, deepseek: &str, key: &str) -> Result<(), SetupError> {
    let key = key.trim();
    if key.is_empty() || !key.bytes().all(|byte| byte.is_ascii_graphic()) {
        return Err(SetupError::KeyRefused);
    }
    let request = json!({ "baseURL": deepseek, "apiKey": key });
    let asked = json!({ "settingsNs": ASKS, "request": request });
    match dsh.call("llm/discoverModels", asked).await {
        Ok(_) => {}
        // dsh has one code for every failure, and only its words tell them apart.
        Err(DshError::Refused { message, .. }) => {
            if message.contains(" answered 401") || message.contains(" answered 403") {
                return Err(SetupError::KeyRefused);
            }
            if message.contains("could not reach") {
                return Err(SetupError::KeyNotTried(message));
            }
            // An address that lists no models says nothing against the key.
        }
        Err(error) => return Err(error.into()),
    }
    dsh.call("credentials/set", json!({ "ref": NAME, "value": key }))
        .await?;
    Ok(())
}
