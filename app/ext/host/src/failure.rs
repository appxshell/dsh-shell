//! Failures as TSX gets them: a `code` to act on, and words for a log.

use dsh_host::{SetupError, StartError, service::CallError};
use nsh_core::prelude::JsError;

const NOT_STARTED: &str = "ERR_HOST_START";

pub(crate) fn start_failed(error: StartError) -> JsError {
    let code = match error {
        StartError::AlreadyRunning => "ERR_HOST_ALREADY_RUNNING",
        _ => NOT_STARTED,
    };
    failed(error, code)
}

pub(crate) fn no_home() -> JsError {
    failed(
        "the system doesn't tell which folder is this user's own",
        NOT_STARTED,
    )
}

/// By the protocol's own names, as over link.
pub(crate) fn refused(error: CallError) -> JsError {
    let name = error.name();
    failed(error, name)
}

pub(crate) fn setup_failed(error: SetupError) -> JsError {
    let code = match error {
        SetupError::PluginNotAdded(_) => "ERR_SETUP_PLUGIN",
        SetupError::KeyRefused => "ERR_SETUP_KEY_REFUSED",
        SetupError::KeyNotTried(_) => "ERR_SETUP_KEY_NOT_TRIED",
        SetupError::Dsh(_) => "ERR_SETUP_NO_DSH",
    };
    failed(error, code)
}

pub(crate) fn not_running() -> JsError {
    failed("the host isn't running", "ERR_HOST_NOT_RUNNING")
}

pub(crate) fn failed(why: impl ToString, code: &str) -> JsError {
    JsError::Error(why.to_string()).with_code(code)
}
