mod engine;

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
        .setup(|app| {
            let started = Engine::spawn(app.handle().clone());
            if let Err(e) = &started {
                eprintln!("[app] {e}");
            }
            app.manage(EngineState(Mutex::new(started)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine_call, engine_restart, startup_paths])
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
