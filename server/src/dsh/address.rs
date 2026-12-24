use std::{fmt, net::IpAddr, str::FromStr};

use reqwest::{
    Client, StatusCode, Url,
    header::{HeaderValue, SET_COOKIE},
};
use thiserror::Error;

use super::DshError;

/// Where a dsh web answers and the launch token that opens it: the address dsh prints when it starts.
///
/// The token gives full control of dsh, so `Debug` leaves it out.
#[derive(Clone, PartialEq, Eq)]
pub(super) struct DshAddress {
    origin: Url,
    token: String,
}

/// A text that isn't the address of a dsh on this computer.
#[derive(Debug, Error, PartialEq, Eq)]
#[error("not the address of a dsh on this computer")]
pub(super) struct InvalidAddress;

/// Whether an address leads to this computer and nowhere else. What dsh is told and says passes in the clear.
pub(super) fn is_local(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    let ip = host.trim_start_matches('[').trim_end_matches(']').parse();
    url.scheme() == "http" && url.path() == "/" && ip.is_ok_and(|ip: IpAddr| ip.is_loopback())
}

impl FromStr for DshAddress {
    type Err = InvalidAddress;

    fn from_str(text: &str) -> Result<Self, InvalidAddress> {
        let mut url = Url::parse(text).map_err(|_| InvalidAddress)?;
        if !is_local(&url) {
            return Err(InvalidAddress);
        }
        let token = match url.query_pairs().collect::<Vec<_>>().as_slice() {
            [(name, token)] if name == "token" && !token.is_empty() => token.to_string(),
            _ => return Err(InvalidAddress),
        };
        url.set_query(None);
        url.set_fragment(None);
        Ok(Self { origin: url, token })
    }
}

impl fmt::Debug for DshAddress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "DshAddress({})", self.origin)
    }
}

impl DshAddress {
    pub(super) fn origin(&self) -> &Url {
        &self.origin
    }

    /// Exchanges the launch token for the cookie of a new connection, one that may answer dsh's requests.
    ///
    /// dsh lets each cookie open one event socket and revokes it when that socket closes, so every connection starts
    /// with a sign-in.
    pub(super) async fn sign_in(&self, http: &Client) -> Result<HeaderValue, DshError> {
        let mut url = self.origin.join("connect").expect("a valid path");
        url.query_pairs_mut()
            .append_pair("token", &self.token)
            .append_pair("interactions", "answer");
        let response = http.get(url).send().await?;
        match response.status() {
            StatusCode::FOUND => {}
            StatusCode::UNAUTHORIZED => return Err(DshError::SignInRefused),
            status => return Err(DshError::Protocol(format!("sign-in answered {status}"))),
        }
        let cookie = response
            .headers()
            .get(SET_COOKIE)
            .and_then(|cookie| cookie.to_str().ok()?.split(';').next())
            .and_then(|pair| HeaderValue::from_str(pair).ok());
        let Some(mut cookie) = cookie else {
            return Err(DshError::Protocol("sign-in set no cookie".into()));
        };
        cookie.set_sensitive(true);
        Ok(cookie)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_reads_what_dsh_prints() {
        let address: DshAddress = "http://127.0.0.1:3080/?token=s3cret".parse().unwrap();
        assert_eq!(address.origin.as_str(), "http://127.0.0.1:3080/");
        assert_eq!(address.token, "s3cret");
    }

    #[test]
    fn it_takes_only_this_computer() {
        for text in [
            "http://192.168.1.4:3080/?token=s3cret",
            "http://127.0.0.1.example.com/?token=s3cret",
            "https://127.0.0.1:3080/?token=s3cret",
            "http://127.0.0.1:3080/",
            "http://127.0.0.1:3080/?token=",
            "http://127.0.0.1:3080/?token=a&token=b",
            "not an address",
        ] {
            assert_eq!(text.parse::<DshAddress>(), Err(InvalidAddress), "{text}");
        }
    }

    #[test]
    fn it_never_shows_the_token() {
        let address: DshAddress = "http://127.0.0.1:3080/?token=s3cret".parse().unwrap();
        assert!(!format!("{address:?}").contains("s3cret"));
    }
}
