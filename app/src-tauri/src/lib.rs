mod engine;
mod keystore;

use engine::{Engine, EngineError};
use serde_json::Value;
use std::sync::{Arc, Mutex};
use tauri::{Manager, RunEvent, State};

/// The running engine, or the reason it could not start.
struct EngineState(Mutex<Result<Arc<Engine>, String>>);

impl EngineState {
    fn get(&self) -> Result<Arc<Engine>, EngineError> {
        match &*self.0.lock().unwrap() {
            Ok(engine) => Ok(engine.clone()),
            Err(reason) => Err(EngineError { code: "engine_unavailable".into(), message: reason.clone(), data: Value::Null }),
        }
    }
}

/// Call any engine command: the UI's single entry point into the engine.
#[tauri::command]
async fn engine_call(state: State<'_, EngineState>, method: String, params: Option<Value>) -> Result<Value, EngineError> {
    let engine = state.get()?;
    engine.call(&method, params.unwrap_or(Value::Object(Default::default()))).await
}

/// Restart the engine after it crashed or failed to start.
#[tauri::command]
fn engine_restart(app: tauri::AppHandle, state: State<'_, EngineState>) -> Result<(), String> {
    let mut slot = state.0.lock().unwrap();
    if let Ok(old) = &*slot {
        old.shutdown();
    }
    let started = Engine::spawn(app);
    let result = started.as_ref().map(|_| ()).map_err(|e| e.clone());
    *slot = started;
    result
}

/// Whether an Anthropic API key is stored in the OS keychain (the key itself never leaves Rust).
#[tauri::command]
fn ai_key_status() -> Value {
    serde_json::json!({ "stored": keystore::read().is_some() })
}

/// Store the key in the OS keychain (or remove it with null/blank) and hand it to the running engine.
#[tauri::command]
async fn ai_set_key(state: State<'_, EngineState>, key: Option<String>) -> Result<Value, EngineError> {
    keystore::write(key.as_deref())
        .map_err(|message| EngineError { code: "keychain".into(), message, data: Value::Null })?;
    let engine = state.get()?;
    let stored = keystore::read();
    engine.call("agent.setKey", serde_json::json!({ "key": stored.unwrap_or_default() })).await
}

/// Stop the engine before an update installs, so the installer can replace its files.
#[tauri::command]
fn engine_shutdown(state: State<'_, EngineState>) {
    let mut slot = state.0.lock().unwrap();
    if let Ok(engine) = &*slot {
        engine.shutdown();
    }
    *slot = Err("The engine was stopped to install an update.".into());
}

/// The engine's last messages, for Window > Warnings.
#[tauri::command]
fn engine_log() -> Vec<String> {
    engine::log_lines()
}

#[tauri::command]
fn engine_log_clear() {
    engine::clear_log();
}

/// Font files passed on the command line (`bilicfont-editor.exe a.otf b.sfd`),
/// also what Explorer's "Open with" passes. Only existing files are returned.
#[tauri::command]
fn startup_paths() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-') && std::path::Path::new(a).is_file())
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let started = Engine::spawn(app.handle().clone());
            if let Err(e) = &started {
                eprintln!("[app] {e}");
            }
            app.manage(EngineState(Mutex::new(started)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            engine_call,
            engine_restart,
            engine_shutdown,
            startup_paths,
            engine_log,
            engine_log_clear,
            ai_key_status,
            ai_set_key
        ])
        .build(tauri::generate_context!())
        .expect("error while building BilicFont Editor");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<EngineState>() {
                if let Ok(engine) = &*state.0.lock().unwrap() {
                    engine.shutdown();
                }
            }
        }
    });
}
