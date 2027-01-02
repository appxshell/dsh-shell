use std::path::Path;

use reqwest::{Client, Method, RequestBuilder, Response};
use serde::de::DeserializeOwned;
use thiserror::Error;
use xshell_link_rust::{Device, iroh::EndpointId};

use super::{KnownDevice, Offer, Refusal, Renaming, socket};
use crate::{local_http, service::Status};

/// The host that is running on a state folder, for another program of the same user.
pub struct Control(Client);

#[derive(Debug, Error)]
pub enum ControlError {
    #[error("DSH Shell isn't running on this computer")]
    NotRunning,
    /// The host's own words.
    #[error("{0}")]
    Refused(String),
    #[error("DSH Shell stopped before it answered")]
    Stopped,
    #[error(
        "DSH Shell answered in a way this program doesn't understand. Is it of another version?"
    )]
    NotUnderstood,
}

impl From<reqwest::Error> for ControlError {
    fn from(error: reqwest::Error) -> Self {
        if error.is_connect() {
            Self::NotRunning
        } else if error.is_decode() {
            Self::NotUnderstood
        } else {
            Self::Stopped
        }
    }
}

/// A pairing code that the host made for this program to show. Dropping it ends the code.
pub struct OfferedCode {
    /// What a device scans or pastes.
    pub text: String,
    /// Whether only a device that can reach this computer directly can use it.
    pub local_only: bool,
    answer: Response,
    read: Vec<u8>,
}

impl Control {
    /// Whether a host runs there shows with the first request.
    pub fn new(state_folder: &Path) -> Self {
        let client = local_http::client().unix_socket(socket(state_folder));
        Self(client.build().expect("nothing in it can fail"))
    }

    pub async fn status(&self) -> Result<Status, ControlError> {
        self.ask(Method::GET, "status").await
    }

    /// The paired devices, the one that paired first at the front.
    pub async fn devices(&self) -> Result<Vec<KnownDevice>, ControlError> {
        self.ask(Method::GET, "devices").await
    }

    pub async fn rename(&self, device: EndpointId, name: &str) -> Result<(), ControlError> {
        let name = Renaming { name: name.into() };
        let request = self.request(Method::PATCH, &format!("devices/{device}"));
        read(send(request.json(&name)).await?).await
    }

    /// Takes a device off the list, for good: to come back it has to pair again.
    pub async fn revoke(&self, device: EndpointId) -> Result<(), ControlError> {
        self.ask(Method::DELETE, &format!("devices/{device}")).await
    }

    /// Makes a code that lets one device pair, within a few minutes.
    pub async fn create_code(&self) -> Result<OfferedCode, ControlError> {
        let mut answer = send(self.request(Method::POST, "pairing-codes")).await?;
        let mut read = Vec::new();
        let offer: Offer = next(&mut answer, &mut read).await?;
        Ok(OfferedCode {
            text: offer.text,
            local_only: offer.local_only,
            answer,
            read,
        })
    }

    async fn ask<Answer: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
    ) -> Result<Answer, ControlError> {
        read(send(self.request(method, path)).await?).await
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        // The name of the computer is for HTTP's sake: the socket is the address.
        self.0.request(method, format!("http://localhost/{path}"))
    }
}

impl OfferedCode {
    /// Waits for the device that pairs with it; `None` when the code expired.
    pub async fn paired(mut self) -> Result<Option<Device>, ControlError> {
        next(&mut self.answer, &mut self.read).await
    }
}

async fn send(request: RequestBuilder) -> Result<Response, ControlError> {
    let answer = request.send().await?;
    if answer.status().is_success() {
        return Ok(answer);
    }
    let Refusal { message } = read(answer).await?;
    Err(ControlError::Refused(message))
}

async fn read<Answer: DeserializeOwned>(answer: Response) -> Result<Answer, ControlError> {
    Ok(answer.json().await?)
}

/// The next line of an answer that comes in several. `read` is what has come of the one after it.
async fn next<Line: DeserializeOwned>(
    answer: &mut Response,
    read: &mut Vec<u8>,
) -> Result<Line, ControlError> {
    loop {
        if let Some(end) = read.iter().position(|&byte| byte == b'\n') {
            let line: Vec<u8> = read.drain(..=end).collect();
            return serde_json::from_slice(&line).map_err(|_| ControlError::NotUnderstood);
        }
        let more = answer.chunk().await?.ok_or(ControlError::Stopped)?;
        read.extend_from_slice(&more);
    }
}
