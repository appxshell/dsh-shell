use std::error::Error;

use dsh_host::control::Control;

use crate::qr_code;

/// Shows a pairing code, as a QR code to scan and as text to paste, and waits for what becomes of it.
pub async fn pair(control: &Control) -> Result<(), Box<dyn Error>> {
    let code = control.create_code().await?;
    println!("Scan this in DSH Shell on the other device, or paste the text below it there.");
    println!("It lets one device in, within a few minutes and while this command runs.\n");
    // One too long to draw can still be pasted.
    if let Ok(picture) = qr_code::draw(&code.text) {
        println!("{picture}");
    }
    println!("{}\n", code.text);
    if code.local_only {
        println!("No relay is connected, so only a device on the same network can use it.");
    }
    match code.paired().await? {
        Some(device) => {
            println!("{} has paired", device.name);
            Ok(())
        }
        None => Err("The code has expired. Run `dsh-shell pair` for a new one".into()),
    }
}
