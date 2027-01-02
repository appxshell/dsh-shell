//! Plain HTTP that never leaves this computer: to dsh, and to the host that is running.

use std::sync::Arc;

use reqwest::{Client, ClientBuilder, redirect::Policy};

pub(crate) fn client() -> ClientBuilder {
    Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .tls_backend_preconfigured(no_tls())
}

/// No certificate is good here, since nothing is encrypted. reqwest has to be told, since link's own use of it turns TLS
/// on for everyone, without the cryptography that it then asks for.
#[expect(
    deprecated,
    reason = "what ring lacks is for connections over TLS, and this makes none"
)]
fn no_tls() -> rustls::ClientConfig {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("ring has the default versions")
        .with_root_certificates(rustls::RootCertStore::empty())
        .with_no_client_auth()
}
