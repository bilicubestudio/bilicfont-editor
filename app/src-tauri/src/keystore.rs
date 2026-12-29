//! The Anthropic API key for the AI designer, kept in the OS keychain
//! (Windows Credential Manager, macOS Keychain, Secret Service on Linux).
//! The key never goes to the webview: the UI can only ask whether one is stored,
//! store a new one or remove it. The engine receives it at launch
//! (BILIC_ANTHROPIC_API_KEY) and through `agent.setKey` when it changes.

use keyring::Entry;

const SERVICE: &str = "BilicFont Editor";
const ACCOUNT: &str = "anthropic-api-key";

fn entry() -> Result<Entry, String> {
    Entry::new(SERVICE, ACCOUNT).map_err(|e| format!("the OS keychain is unavailable: {e}"))
}

/// The stored key, if any. Errors (no keychain, no entry) read as "no key".
pub fn read() -> Option<String> {
    let key = entry().ok()?.get_password().ok()?;
    let key = key.trim().to_string();
    (!key.is_empty()).then_some(key)
}

/// Store `key`, or remove the stored key when it is None or blank.
pub fn write(key: Option<&str>) -> Result<(), String> {
    let entry = entry()?;
    match key.map(str::trim).filter(|k| !k.is_empty()) {
        Some(k) => entry.set_password(k).map_err(|e| format!("could not save the key in the OS keychain: {e}")),
        None => match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("could not remove the key from the OS keychain: {e}")),
        },
    }
}
