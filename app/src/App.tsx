import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { closeFont, exportFont, newFont, openFont, saveFont, saveFontAs } from "./actions";
import { engine, onEngineEvent, onEngineExited } from "./engine";
import { useApp } from "./store";
import GlyphGrid from "./components/GlyphGrid";
import Inspector from "./components/Inspector";

function useEngineConnection() {
  const setEngine = useApp((s) => s.setEngine);
  useEffect(() => {
    let disposed = false;
    const connect = async () => {
      try {
        const info = await engine.info();
        if (!disposed) setEngine("ready", null, info.fontforgeVersion);
      } catch (err) {
        if (!disposed) setEngine("down", err instanceof Error ? err.message : String(err));
      }
    };
    const unlisten = [
      onEngineEvent((e) => {
        const { docs, refreshDoc } = useApp.getState();
        if (e.type === "engine.ready") connect();
        if ((e.type === "font.changed" || e.type === "font.saved") && docs[e.fontId]) refreshDoc(e.fontId);
      }),
      onEngineExited(() => setEngine("down", "The engine stopped. Restart it to continue; unsaved changes were lost.")),
    ];
    connect();
    return () => {
      disposed = true;
      unlisten.forEach((p) => p.then((off) => off()));
    };
  }, [setEngine]);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      const actions: Record<string, () => unknown> = {
        n: newFont,
        o: openFont,
        s: e.shiftKey ? saveFontAs : saveFont,
        e: exportFont,
      };
      if (key === "w") {
        const id = useApp.getState().activeId;
        if (id) {
          e.preventDefault();
          closeFont(id);
        }
        return;
      }
      if (actions[key]) {
        e.preventDefault();
        actions[key]();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function useWindowTitle() {
  const title = useApp((s) => {
    const doc = s.activeId ? s.docs[s.activeId] : null;
    return doc ? `${doc.summary.dirty ? "• " : ""}${doc.summary.familyName} — BilicFont Editor` : "BilicFont Editor";
  });
  useEffect(() => {
    getCurrentWindow().setTitle(title).catch(() => {});
  }, [title]);
}

function Toolbar() {
  const hasDoc = useApp((s) => s.activeId !== null);
  const ready = useApp((s) => s.engineStatus === "ready");
  return (
    <header className="toolbar">
      <div className="brand">
        <span className="logo">B</span>
        <span>BilicFont Editor</span>
      </div>
      <nav className="actions">
        <button onClick={newFont} disabled={!ready} title="New font (Ctrl+N)">New</button>
        <button onClick={openFont} disabled={!ready} title="Open font (Ctrl+O)">Open…</button>
        <span className="sep" />
        <button onClick={saveFont} disabled={!hasDoc} title="Save (Ctrl+S)">Save</button>
        <button onClick={saveFontAs} disabled={!hasDoc} title="Save as (Ctrl+Shift+S)">Save as…</button>
        <button className="primary" onClick={exportFont} disabled={!hasDoc} title="Export OTF/TTF/WOFF2 (Ctrl+E)">
          Export…
        </button>
      </nav>
    </header>
  );
}

function Tabs() {
  const order = useApp((s) => s.order);
  const docs = useApp((s) => s.docs);
  const activeId = useApp((s) => s.activeId);
  const setActive = useApp((s) => s.setActive);
  if (order.length === 0) return null;
  return (
    <div className="tabs" role="tablist">
      {order.map((id) => {
        const s = docs[id].summary;
        return (
          <div key={id} role="tab" aria-selected={id === activeId} className={`tab${id === activeId ? " active" : ""}`}>
            <button className="tab-name" onClick={() => setActive(id)}>
              {s.dirty ? <span className="dot" title="Unsaved changes" /> : null}
              {s.familyName}
            </button>
            <button className="tab-close" onClick={() => closeFont(id)} title="Close (Ctrl+W)" aria-label={`Close ${s.familyName}`}>
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Welcome() {
  const ready = useApp((s) => s.engineStatus === "ready");
  return (
    <div className="welcome">
      <h1>Start a font</h1>
      <p>Open an existing font or begin a new one. Your font is edited by the FontForge engine running alongside the app.</p>
      <div className="welcome-actions">
        <button className="primary" onClick={openFont} disabled={!ready}>Open a font…</button>
        <button onClick={newFont} disabled={!ready}>New font</button>
      </div>
      <p className="muted">Supports .sfd, .otf, .ttf, .woff, .woff2 and .ufo</p>
    </div>
  );
}

function EngineBanner() {
  const status = useApp((s) => s.engineStatus);
  const message = useApp((s) => s.engineMessage);
  const setEngine = useApp((s) => s.setEngine);
  if (status !== "down") return null;
  const restart = async () => {
    setEngine("starting");
    try {
      await engine.restart();
      const info = await engine.info();
      setEngine("ready", null, info.fontforgeVersion);
      useApp.setState({ docs: {}, order: [], activeId: null, selectedGlyph: null });
    } catch (err) {
      setEngine("down", err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="banner error">
      <span>{message ?? "The engine is not running."}</span>
      <button onClick={restart}>Restart engine</button>
    </div>
  );
}

function StatusBar() {
  const status = useApp((s) => s.engineStatus);
  const version = useApp((s) => s.fontforgeVersion);
  const busy = useApp((s) => s.busy);
  const error = useApp((s) => s.error);
  const clearError = useApp((s) => s.clearError);
  return (
    <footer className="statusbar">
      <span className={`engine-dot ${status}`} />
      <span>{status === "ready" ? `Engine ready · FontForge ${version}` : status === "starting" ? "Starting engine…" : "Engine stopped"}</span>
      {busy ? <span className="muted">· {busy}…</span> : null}
      {error ? (
        <button className="status-error" onClick={clearError} title="Dismiss">
          {error} ×
        </button>
      ) : null}
    </footer>
  );
}

export default function App() {
  useEngineConnection();
  useShortcuts();
  useWindowTitle();
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const selectedGlyph = useApp((s) => s.selectedGlyph);
  const selectGlyph = useApp((s) => s.selectGlyph);

  return (
    <div className="app">
      <Toolbar />
      <EngineBanner />
      <Tabs />
      <main className="workspace">
        {doc ? (
          <>
            <GlyphGrid grid={doc.grid} selected={selectedGlyph} onSelect={selectGlyph} />
            <Inspector doc={doc} selectedGlyph={selectedGlyph} />
          </>
        ) : (
          <Welcome />
        )}
      </main>
      <StatusBar />
    </div>
  );
}
