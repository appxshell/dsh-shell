//! A QR code in the terminal.

use std::fmt::Write;

use qrcode::{Color, EcLevel, QrCode, types::QrError};

/// The light border that a reader needs around the code, in modules.
const BORDER: usize = 4;

/// Draws it as text, two modules to a character: black on white whatever the terminal's own colors are, since many
/// readers don't know a code with the colors turned round.
pub(super) fn draw(text: &str) -> Result<String, QrError> {
    let code = QrCode::with_error_correction_level(text, EcLevel::L)?;
    let size = code.width();
    let modules = code.into_colors();
    let dark = |x: usize, y: usize| {
        let inside = |at: usize| at.checked_sub(BORDER).filter(|&at| at < size);
        match (inside(x), inside(y)) {
            (Some(x), Some(y)) => modules[y * size + x] == Color::Dark,
            _ => false,
        }
    };
    let side = size + 2 * BORDER;
    let mut text = String::new();
    for y in (0..side).step_by(2) {
        text.push_str("\x1b[30;107m");
        for x in 0..side {
            text.push(match (dark(x, y), dark(x, y + 1)) {
                (true, true) => '█',
                (true, false) => '▀',
                (false, true) => '▄',
                (false, false) => ' ',
            });
        }
        writeln!(text, "\x1b[0m").expect("writing to a String never fails");
    }
    Ok(text)
}
