// Window > Warnings (M19.7): what the engine printed (FontForge's own warnings, Python tracebacks), newest last.
// The app keeps the last lines itself (engine_log), so the window also shows what came before it was opened.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";

export type LogLevel = "error" | "warning" | "info";

export interface LogLine {
  text: string;
  level: LogLevel;
}

const MAX_LINES = 2000;

/** How serious a line looks: tracebacks and errors, warnings, or plain output. */
export function logLevel(text: string): LogLevel {
  if (/traceback|error|exception|failed|fatal|segmentation|corrupt/i.test(text)) return "error";
  if (/warn|internal|could not|can't|cannot|missing|bad |invalid|overflow|duplicate/i.test(text)) return "warning";
  return "info";
}

/**
 * Give each line a level. A Python traceback is one error from its first line to the line naming the error; an
 * indented line carries on the message before it (FontForge wraps long messages), so it takes that line's level.
 */
export function classify(lines: string[], before: LogLevel = "info"): LogLine[] {
  let inTrace = false;
  let prev = before;
  return lines.map((text): LogLine => {
    let level: LogLevel;
    if (/^Traceback \(most recent call last\)/.test(text)) (inTrace = true), (level = "error");
    else if (inTrace) {
      // The last line names the error ("ValueError: ...").
      if (!/^\s/.test(text)) inTrace = false;
      level = "error";
    } else if (/^\s+\S/.test(text)) level = prev;
    else level = logLevel(text);
    prev = level;
    return { text, level };
  });
}

interface WarningsState {
  open: boolean;
  lines: LogLine[];
  /** Errors and warnings that came in since the window was last open. */
  unseen: number;
  show: (open: boolean) => void;
  clear: () => Promise<void>;
}

export const useWarnings = create<WarningsState>((set) => ({
  open: false,
  lines: [],
  unseen: 0,
  show: (open) => set(open ? { open, unseen: 0 } : { open }),
  clear: async () => {
    await invoke("engine_log_clear").catch(() => {});
    set({ lines: [], unseen: 0 });
  },
}));

/** Load what the engine printed so far and follow what it prints next. Returns the function that stops following. */
export function followEngineLog(onError?: () => void): () => void {
  invoke<string[]>("engine_log")
    .then((lines) => useWarnings.setState({ lines: classify(lines).slice(-MAX_LINES) }))
    .catch(() => {});
  let pending: string[] = [];
  let timer = 0;
  // Lines come in bursts (a traceback is a dozen lines): add them to the list together.
  const flush = () => {
    timer = 0;
    const s = useWarnings.getState();
    const added = classify(pending, s.lines[s.lines.length - 1]?.level);
    pending = [];
    const serious = added.filter((l) => l.level !== "info").length;
    useWarnings.setState({
      lines: [...s.lines, ...added].slice(-MAX_LINES),
      unseen: s.open ? 0 : s.unseen + serious,
    });
    if (added.some((l) => l.level === "error")) onError?.();
  };
  const off = listen<string>("engine://log", (e) => {
    pending.push(e.payload);
    if (!timer) timer = window.setTimeout(flush, 100);
  });
  return () => {
    off.then((f) => f()).catch(() => {});
    if (timer) window.clearTimeout(timer);
  };
}
