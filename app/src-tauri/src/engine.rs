//! Bridge to the Python engine sidecar (`python -m bilic_engine serve`).
//!
//! The sidecar speaks line-delimited JSON-RPC 2.0 on stdin/stdout. Requests from
//! the UI get an id and wait on a oneshot channel; a reader thread routes each
//! response to its waiter and forwards engine events to the webview as
//! `engine://event`. If the process dies, waiters get an error and the UI gets
//! `engine://exited`.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;

const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

type Pending = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, EngineError>>>>>;

/// Error returned to the UI. `code` is the engine's code string
/// ("unsaved_changes", "needs_path", "not_found", ...) or a bridge code.
#[derive(Debug, Clone, Serialize)]
pub struct EngineError {
    pub code: String,
    pub message: String,
    pub data: Value,
}

impl EngineError {
    fn bridge(code: &str, message: impl Into<String>) -> Self {
        Self { code: code.into(), message: message.into(), data: Value::Null }
    }
}

pub struct Engine {
    child: Mutex<Child>,
    stdin: Mutex<ChildStdin>,
    pending: Pending,
    next_id: AtomicU64,
}

/// How to launch the sidecar.
///
/// Installed builds ship the frozen engine (PyInstaller) in `<resources>/engine/`.
/// Development builds run Python on the source tree; `BILIC_PYTHON` and
/// `BILIC_SIDECAR_SRC` override where those are, and `BILIC_ENGINE` points at a
/// frozen engine explicitly.
enum LaunchConfig {
    Frozen { exe: PathBuf },
    Source { python: PathBuf, sidecar_src: PathBuf },
}

impl LaunchConfig {
    fn resolve(app: &AppHandle) -> Self {
        if let Some(exe) = std::env::var_os("BILIC_ENGINE") {
            return Self::Frozen { exe: exe.into() };
        }
        let exe_name = if cfg!(windows) { "bilic-engine.exe" } else { "bilic-engine" };
        if let Ok(res) = app.path().resource_dir() {
            let exe = res.join("engine").join(exe_name);
            if exe.is_file() {
                return Self::Frozen { exe };
            }
        }
        let default_python = if cfg!(windows) { r"C:\msys64\ucrt64\bin\python.exe" } else { "python3" };
        let python = std::env::var_os("BILIC_PYTHON").map(PathBuf::from).unwrap_or_else(|| default_python.into());
        let sidecar_src = std::env::var_os("BILIC_SIDECAR_SRC").map(PathBuf::from).unwrap_or_else(|| {
            // <repo>/app/src-tauri -> <repo>/sidecar/src
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("sidecar").join("src")
        });
        Self::Source { python, sidecar_src }
    }

    fn command(&self) -> Command {
        match self {
            Self::Frozen { exe } => {
                let mut cmd = Command::new(exe);
                cmd.arg("serve");
                cmd
            }
            Self::Source { python, sidecar_src } => {
                let mut cmd = Command::new(python);
                cmd.args(["-u", "-m", "bilic_engine", "serve"]).env("PYTHONPATH", sidecar_src);
                cmd
            }
        }
    }

    fn describe(&self) -> String {
        match self {
            Self::Frozen { exe } => format!("{}", exe.display()),
            Self::Source { python, .. } => format!("{}; set BILIC_PYTHON to the MSYS2 python.exe", python.display()),
        }
    }
}

/// The engine's last messages (FontForge warnings, Python tracebacks), newest last, for Window > Warnings.
const LOG_LINES: usize = 2000;
static LOG: std::sync::OnceLock<Mutex<std::collections::VecDeque<String>>> = std::sync::OnceLock::new();

fn push_log(line: &str) {
    let mut log = LOG.get_or_init(Default::default).lock().unwrap();
    if log.len() == LOG_LINES {
        log.pop_front();
    }
    log.push_back(line.to_string());
}

pub fn log_lines() -> Vec<String> {
    LOG.get_or_init(Default::default).lock().unwrap().iter().cloned().collect()
}

pub fn clear_log() {
    LOG.get_or_init(Default::default).lock().unwrap().clear();
}

impl Engine {
    pub fn spawn(app: AppHandle) -> Result<Arc<Self>, String> {
        let cfg = LaunchConfig::resolve(&app);
        let mut cmd = cfg.command();
        cmd.env("PYTHONIOENCODING", "utf-8")
            .env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        // The AI designer's key, from the OS keychain. It is never logged or sent to the webview.
        match crate::keystore::read() {
            Some(key) => cmd.env("BILIC_ANTHROPIC_API_KEY", key),
            None => cmd.env_remove("BILIC_ANTHROPIC_API_KEY"),
        };
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = cmd.spawn().map_err(|e| {
            format!("could not start the engine ({}): {e}", cfg.describe())
        })?;

        let stdin = child.stdin.take().ok_or("engine stdin unavailable")?;
        let stdout = child.stdout.take().ok_or("engine stdout unavailable")?;
        let stderr = child.stderr.take().ok_or("engine stderr unavailable")?;
        let pending: Pending = Arc::new(Mutex::new(HashMap::new()));

        // stdout: responses and events
        {
            let pending = pending.clone();
            let app = app.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    let Ok(line) = line else { break };
                    let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                        eprintln!("[engine] non-JSON line on stdout: {line}");
                        continue;
                    };
                    if msg.get("method").and_then(Value::as_str) == Some("event") {
                        let _ = app.emit("engine://event", msg.get("params").cloned().unwrap_or(Value::Null));
                        continue;
                    }
                    let Some(id) = msg.get("id").and_then(Value::as_u64) else {
                        eprintln!("[engine] message without id: {line}");
                        continue;
                    };
                    let waiter = pending.lock().unwrap().remove(&id);
                    if let Some(tx) = waiter {
                        let outcome = match (msg.get("result"), msg.get("error")) {
                            (_, Some(err)) => Err(EngineError {
                                code: err
                                    .pointer("/data/code")
                                    .and_then(Value::as_str)
                                    .unwrap_or("rpc_error")
                                    .to_string(),
                                message: err.get("message").and_then(Value::as_str).unwrap_or("engine error").to_string(),
                                data: err.get("data").cloned().unwrap_or(Value::Null),
                            }),
                            (Some(result), None) => Ok(result.clone()),
                            (None, None) => Ok(Value::Null),
                        };
                        let _ = tx.send(outcome);
                    }
                }
                // stdout closed: the engine is gone.
                for (_, tx) in pending.lock().unwrap().drain() {
                    let _ = tx.send(Err(EngineError::bridge("engine_exited", "the engine process exited")));
                }
                let _ = app.emit("engine://exited", Value::Null);
            });
        }

        // stderr: forward to our stderr for debugging, and keep the last lines for the Warnings window.
        {
            let app = app.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    eprintln!("[engine] {line}");
                    push_log(&line);
                    let _ = app.emit("engine://log", line);
                }
            });
        }

        Ok(Arc::new(Self { child: Mutex::new(child), stdin: Mutex::new(stdin), pending, next_id: AtomicU64::new(1) }))
    }

    pub async fn call(&self, method: &str, params: Value) -> Result<Value, EngineError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        self.pending.lock().unwrap().insert(id, tx);

        let msg = json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params});
        let write = {
            let mut stdin = self.stdin.lock().unwrap();
            writeln!(stdin, "{msg}").and_then(|_| stdin.flush())
        };
        if let Err(e) = write {
            self.pending.lock().unwrap().remove(&id);
            return Err(EngineError::bridge("engine_unavailable", format!("could not write to the engine: {e}")));
        }

        match tokio::time::timeout(REQUEST_TIMEOUT, rx).await {
            Ok(Ok(outcome)) => outcome,
            Ok(Err(_)) => Err(EngineError::bridge("engine_exited", "the engine process exited")),
            Err(_) => {
                self.pending.lock().unwrap().remove(&id);
                Err(EngineError::bridge("timeout", format!("{method} took longer than {}s", REQUEST_TIMEOUT.as_secs())))
            }
        }
    }

    /// Ask the engine to exit, then make sure it does.
    pub fn shutdown(&self) {
        {
            let mut stdin = self.stdin.lock().unwrap();
            let _ = writeln!(stdin, "{}", json!({"jsonrpc": "2.0", "method": "engine.shutdown"}));
            let _ = stdin.flush();
        }
        let mut child = self.child.lock().unwrap();
        for _ in 0..20 {
            if matches!(child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
    }
}
