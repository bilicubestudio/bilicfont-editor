import { useEffect, useState } from "react";
import { loadStroke } from "./editor/stroke";
import { syncStrokePen } from "./strokePen";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { closeFont, exportFont, newFont, openFont, openFontAt, openStartupFiles, saveFont, saveFontAs, stepHistory } from "./actions";
import { getVersion } from "@tauri-apps/api/app";
import { FilePlus, FolderOpen } from "lucide-react";
import { ago, folderOf, useRecent } from "./recentFonts";
import { engine, onEngineEvent, onEngineExited } from "./engine";
import { useApp, type FontView, type OpenDoc } from "./store";
import { useTheme, type Theme } from "./theme";
import GlyphGrid from "./components/GlyphGrid";
import ErrorBoundary from "./components/ErrorBoundary";
import Dock from "./dock/Dock";
import GlyphEditor from "./components/GlyphEditor";
import MetricsView from "./components/MetricsView";
import PreviewView from "./components/PreviewView";
import FeaturesView from "./components/FeaturesView";
import ValidationView from "./components/ValidationView";
import ExportDialog from "./components/ExportDialog";
import SaveWorkspaceDialog from "./dock/SaveWorkspaceDialog";
import { useFamily } from "./family";
import SpacingDialog from "./components/SpacingDialog";
import GlyphDialog from "./components/GlyphDialog";
import AddGlyphsDialog from "./components/AddGlyphsDialog";
import { deleteGlyphs, duplicateGlyphs, openRenameGlyph, stepGlyph } from "./glyphOps";
import GlyphTabs from "./components/GlyphTabs";
import DesignView from "./components/DesignView";
import AiDialog from "./components/AiDialog";
import AiPanel from "./components/AiPanel";
import { useAgent } from "./agentStore";
import UpdateDialog from "./components/UpdateDialog";
import AboutDialog from "./components/AboutDialog";
import AppMark from "./components/AppMark";
import { engineLabel } from "./about";
import MenuBar from "./components/MenuBar";
import ContextMenu from "./components/ContextMenu";
import Palette from "./components/Palette";
import RecoveryDialog from "./components/RecoveryDialog";
import { autosaveNow, checkRecovery } from "./autosaveRunner";
import { usePrefs } from "./prefs";
import { usePalette } from "./palette";
import { startUpdateChecks, useUpdater } from "./updater";
import { useEditorBus } from "./editorBus";
import { useCidInfo } from "./cid";
import HintsDialog from "./components/HintsDialog";
import HintReviewDialog from "./components/HintReviewDialog";
import InstructionsDialog from "./components/InstructionsDialog";
import GridFitDialog from "./components/GridFitDialog";
import OtherTablesDialog from "./components/OtherTablesDialog";
import VerticalDialog from "./components/VerticalDialog";
import HistogramDialog from "./components/HistogramDialog";
import FontInfoDialog, { useFontInfoDialog } from "./components/FontInfoDialog";
import StyleDialog from "./components/StyleDialog";
import CidDialog from "./components/CidDialog";
import CmapDialog from "./components/CmapDialog";
import GotoDialog from "./components/GotoDialog";
import FindReplaceDialog from "./components/FindReplaceDialog";
import SelectByNameDialog from "./components/SelectByNameDialog";
import MassRenameDialog from "./components/MassRenameDialog";
import GlyphInfoDialog, { openGlyphInfo } from "./components/GlyphInfoDialog";
import GlyphsTransformDialog from "./components/GlyphsTransformDialog";
import { DistortDialog, InsertTextDialog } from "./components/DistortDialogs";
import SimplifyDialog from "./components/SimplifyDialog";
import LayerToolsDialog from "./components/LayerToolsDialog";
import BetweenFontsDialog from "./components/BetweenFontsDialog";
import ImportOutlinesDialog from "./components/ImportOutlinesDialog";
import { ProofDialog, TtcDialog, useProofDialog } from "./components/OutputDialogs";
import DependentsDialog from "./components/DependentsDialog";
import CombinationsDialog from "./components/CombinationsDialog";
import PreferencesDialog from "./components/PreferencesDialog";
import WarningsDialog from "./components/WarningsDialog";
import GuideDialog, { useGuide } from "./components/GuideDialog";
import { usePrefsDialog } from "./prefs";
import { followEngineLog, useWarnings } from "./warnings";
import { openGoto } from "./goto";
import { label } from "./editor/keymap";

function useEngineConnection() {
  const setEngine = useApp((s) => s.setEngine);
  useEffect(() => {
    let disposed = false;
    const connect = async () => {
      try {
        const info = await engine.info();
        if (disposed) return;
        setEngine("ready", null, info.fontforgeVersion);
        engine.mcpStatus().then((m) => useApp.getState().setAiRunning(m.running)).catch(() => {});
        await syncStrokePen(loadStroke());
        openStartupFiles();
      } catch (err) {
        if (!disposed) setEngine("down", err instanceof Error ? err.message : String(err));
      }
    };
    const unlisten = [
      onEngineEvent((e) => {
        const app = useApp.getState();
        const { docs, refreshDoc, updateCells } = app;
        // Changes from AI apps (MCP) and the in-app AI designer reload whatever shows them.
        const fromAi = e.origin === "mcp" || e.origin === "ai";
        if (e.type.startsWith("agent.")) {
          useAgent.getState().apply(e);
          return;
        }
        if (e.type === "engine.ready") connect();
        if (e.type === "mcp.status") app.setAiRunning(e.running);
        if (e.type === "family.changed") useFamily.getState().refreshAll();
        if ((e.type === "font.changed" || e.type === "font.saved") && docs[e.fontId]) {
          // A reload that names its glyphs fetches only their outlines (and the new glyphs'); the rest stay.
          const reload = e.type === "font.changed" && !!e.reload;
          refreshDoc(e.fontId, reload, reload ? e.glyphs : undefined);
        }
        if (e.type === "font.changed" && docs[e.fontId]) {
          // Converting, flattening and subfonts swap the font's glyph set: its CID state is read again.
          if (e.reload || e.fields?.includes("cid")) useCidInfo.getState().load(e.fontId);
          if (e.history) app.setHistory(e.fontId, e.history);
          app.noteChange(e.fontId);
          if (e.glyphs?.length) {
            // A reload already fetches the named glyphs' cells.
            if (!e.reload) updateCells(e.fontId, e.glyphs);
            // The app's own edits are already on screen; an AI app's edits reload open glyph editors.
            if (fromAi) app.bumpRevisions(e.fontId, e.glyphs);
          }
        }
        if (!fromAi) return;
        // Fonts an AI app opens or closes appear and disappear here too.
        if (e.type === "font.opened" && !docs[e.fontId]) {
          engine.fontInfo(e.fontId).then((summary) => useApp.getState().addDoc(summary)).catch(() => {});
        }
        if (e.type === "font.closed" && docs[e.fontId]) app.removeDoc(e.fontId);
        if (e.type === "mcp.connected") app.setAiActivity(e.client ?? "AI app", "connected");
        if (e.type === "mcp.activity") app.setAiActivity(e.client ?? "AI app", e.ok ? e.tool : `${e.tool} failed`);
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
      const key = e.key.toLowerCase();
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      // Glyph keys: F2 renames the open or selected glyph; in the glyph grid Delete deletes and Ctrl+D duplicates.
      const { activeId, docs, glyphDialog } = useApp.getState();
      const doc = activeId ? docs[activeId] : null;
      const inDialog = !!(e.target instanceof Element && e.target.closest("dialog")) || !!glyphDialog;
      if (doc && !inField && !inDialog && !e.altKey) {
        const plain = !(e.ctrlKey || e.metaKey || e.shiftKey);
        if (e.key === "F2" && plain) {
          e.preventDefault();
          openRenameGlyph();
          return;
        }
        if (!doc.editing && doc.view === "glyphs" && (e.key === "Delete" || e.key === "Backspace") && plain) {
          e.preventDefault();
          deleteGlyphs();
          return;
        }
        if (!doc.editing && doc.view === "glyphs" && key === "d" && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
          e.preventDefault();
          duplicateGlyphs();
          return;
        }
      }
      // F1: the user guide, from anywhere but another dialog.
      if (e.key === "F1" && !inDialog) {
        e.preventDefault();
        useGuide.getState().show(true);
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      // Ctrl+,: Preferences.
      if (e.key === "," && !inDialog && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        usePrefsDialog.getState().show(true);
        return;
      }
      // Ctrl+K: command palette; Ctrl+/: shortcut sheet. Both work from anywhere but another dialog.
      if ((key === "k" || e.key === "/") && !inDialog && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        usePalette.getState().show(key === "k" ? "palette" : "shortcuts");
        return;
      }
      // Ctrl+Shift+G: View → Go to glyph.
      if (key === "g" && e.shiftKey && doc && !inDialog && !e.altKey) {
        e.preventDefault();
        openGoto();
        return;
      }
      // Ctrl+] / Ctrl+[: next and previous glyph, as in FontForge.
      if ((e.key === "]" || e.key === "[") && doc && !inField && !inDialog && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        stepGlyph(e.key === "]" ? 1 : -1);
        return;
      }
      const view = VIEWS.find((v) => v.key === key);
      if (view && !e.shiftKey) {
        e.preventDefault();
        useApp.getState().setView(view.id);
        return;
      }
      if ((key === "z" || key === "y") && !inField && !inDialog) {
        e.preventDefault();
        stepHistory(key === "y" || (key === "z" && e.shiftKey));
        return;
      }
      const actions: Record<string, () => unknown> = {
        n: newFont,
        o: openFont,
        s: e.shiftKey ? saveFontAs : saveFont,
        e: exportFont,
      };
      if (key === "f" && e.shiftKey && !inDialog) {
        // Element → Font info, as in FontForge.
        if (useApp.getState().activeId) {
          e.preventDefault();
          useFontInfoDialog.getState().show(true);
        }
        return;
      }
      if (key === "p" && !e.shiftKey && !inDialog) {
        // File → Proof / Print, as Print in FontForge.
        const id = useApp.getState().activeId;
        if (id) {
          e.preventDefault();
          useProofDialog.getState().open(id);
        }
        return;
      }
      if (key === "i" && !e.shiftKey && !inDialog) {
        // Element → Glyph info, as in FontForge.
        if (useApp.getState().activeId) {
          e.preventDefault();
          openGlyphInfo();
        }
        return;
      }
      if (key === "w") {
        // In the glyph editor Ctrl+W closes the glyph and goes back to the grid; in the font window it closes the font.
        const { activeId: id, docs: all, closeGlyph } = useApp.getState();
        if (id) {
          e.preventDefault();
          if (all[id]?.editing) closeGlyph();
          else closeFont(id);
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

/** Autosave every few minutes and as the window closes; offer copies left by a crash whenever the engine starts. */
/** Keep the engine's messages for Window > Warnings; open it on an error when Preferences asks for that. */
function useEngineLog() {
  useEffect(
    () =>
      followEngineLog(() => {
        if (usePrefs.getState().showWarnings && !document.querySelector("dialog[open]")) useWarnings.getState().show(true);
      }),
    [],
  );
}

function useAutosaveLoop() {
  const minutes = usePrefs((s) => s.autosaveMinutes);
  useEffect(() => {
    // Edit > Preferences sets the interval; 0 leaves only the copy made as the window closes.
    if (!minutes) return;
    const timer = window.setInterval(() => void autosaveNow(), minutes * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [minutes]);
  useEffect(() => {
    let was = useApp.getState().engineStatus;
    if (was === "ready") void checkRecovery();
    const unsub = useApp.subscribe((s) => {
      if (s.engineStatus === "ready" && was !== "ready") void checkRecovery();
      was = s.engineStatus;
    });
    // The window closes once this resolves; a slow engine gets three seconds.
    const closing = getCurrentWindow().onCloseRequested(async () => {
      await Promise.race([autosaveNow(), new Promise((r) => setTimeout(r, 3000))]);
    });
    return () => {
      unsub();
      closing.then((off) => off()).catch(() => {});
    };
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

function ThemeToggle() {
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const next: Theme = theme === "light" ? "dark" : "light";
  return (
    <button
      onClick={() => setTheme(next)}
      title={next === "dark" ? "Switch to dark appearance" : "Switch to light appearance"}
      aria-label={next === "dark" ? "Switch to dark appearance" : "Switch to light appearance"}
    >
      {theme === "light" ? (
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.5A6 6 0 0 1 6.5 2.5a6 6 0 1 0 7 7z" /></svg>
      ) : (
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" /><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3" /></svg>
      )}
      {next === "dark" ? "Dark" : "Light"}
    </button>
  );
}

function AiDesignerButton() {
  const hasDoc = useApp((s) => s.activeId !== null);
  const open = useApp((s) => s.aiPanel);
  const setPanel = useApp((s) => s.setAiPanel);
  const working = useAgent((s) => {
    const id = useApp.getState().activeId;
    const state = id ? s.threads[id]?.conversation?.state : undefined;
    return state === "running" || state === "awaiting";
  });
  return (
    <button
      className={open ? "on" : ""}
      onClick={() => setPanel(!open)}
      disabled={!hasDoc}
      aria-pressed={open}
      title="Design this font with Claude, stage by stage"
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2.5 13.5l1-3.5 7-7 2.5 2.5-7 7z M9.5 4l2.5 2.5 M2.5 13.5h11" />
      </svg>
      AI designer
      {working ? <span className="live-dot" aria-hidden="true" /> : null}
    </button>
  );
}

function UpdateButton() {
  const phase = useUpdater((s) => s.phase);
  const version = useUpdater((s) => s.update?.version);
  const setDialog = useUpdater((s) => s.setDialog);
  if (!version || !(phase === "available" || phase === "downloading" || phase === "installing")) return null;
  return (
    <button className="update-button" onClick={() => setDialog(true)} title={`Install BilicFont Editor ${version}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v9 M4.5 7l3.5 3.5 3.5-3.5 M2.5 14.5h11" /></svg>
      Update to {version}
    </button>
  );
}

function AiButton() {
  const ready = useApp((s) => s.engineStatus === "ready");
  const running = useApp((s) => s.aiRunning);
  const setOpen = useApp((s) => s.setAiOpen);
  return (
    <button onClick={() => setOpen(true)} disabled={!ready} title="Let AI apps such as Claude Code or Claude Desktop edit fonts in this window (MCP)">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M5.5 2.5v3 M10.5 2.5v3 M3.5 5.5h9v2.5a4.5 4.5 0 0 1-9 0z M8 12.5v2" />
      </svg>
      AI apps
      {running ? <span className="live-dot" aria-hidden="true" /> : null}
    </button>
  );
}

function Toolbar() {
  const hasDoc = useApp((s) => s.activeId !== null);
  const ready = useApp((s) => s.engineStatus === "ready");
  const history = useApp((s) => (s.activeId ? s.docs[s.activeId]?.history : null));
  return (
    <header className="toolbar">
      <div className="group">
        <button onClick={newFont} disabled={!ready} title="New font (Ctrl+N)">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h5.5L12.5 4.5v10h-8.5z M9.5 1.5v3h3" /></svg>
          New
        </button>
        <button onClick={openFont} disabled={!ready} title="Open font (Ctrl+O)">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.5h4l1.5 1.5h7.5v8.5h-13z" /></svg>
          Open…
        </button>
      </div>
      <span className="sep" />
      <div className="group">
        <button onClick={saveFont} disabled={!hasDoc} title="Save (Ctrl+S)">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5h9l2 2v9h-11z M5 2.5v3.5h5.5v-3.5 M5 13.5v-4h6v4" /></svg>
          Save
        </button>
        <button onClick={saveFontAs} disabled={!hasDoc} title="Save as (Ctrl+Shift+S)">Save as…</button>
      </div>
      <span className="sep" />
      <div className="group">
        <button
          onClick={() => stepHistory(false)}
          disabled={!history?.canUndo}
          title={history?.undoLabel ? `Undo: ${history.undoLabel} (Ctrl+Z)` : "Undo (Ctrl+Z)"}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5L2.5 6.5l3 3 M2.5 6.5h7a4 4 0 0 1 0 8h-3" /></svg>
          Undo
        </button>
        <button
          onClick={() => stepHistory(true)}
          disabled={!history?.canRedo}
          title={history?.redoLabel ? `Redo: ${history.redoLabel} (Ctrl+Shift+Z)` : "Redo (Ctrl+Shift+Z)"}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3.5l3 3-3 3 M13.5 6.5h-7a4 4 0 0 0 0 8h3" /></svg>
          Redo
        </button>
      </div>
      <span className="sep" />
      <div className="group">
        <button onClick={exportFont} disabled={!hasDoc} title="Export OTF, TTF, WOFF2 or UFO (Ctrl+E)">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 10.5v-9 M4.5 5l3.5-3.5 3.5 3.5 M2.5 9.5v5h11v-5" /></svg>
          Export…
        </button>
      </div>
      <span className="spacer" />
      <UpdateButton />
      <AiDesignerButton />
      <AiButton />
      <ThemeToggle />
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
        // Masters of one family share the family name: their tabs show the style too ("Masa Bold").
        const twin = order.some((o) => o !== id && docs[o].summary.familyName === s.familyName);
        const label = twin && s.fullName ? s.fullName : s.familyName;
        return (
          <div key={id} role="tab" aria-selected={id === activeId} className={`tab${id === activeId ? " active" : ""}`}>
            <button className="tab-name" onClick={() => setActive(id)}>
              {s.dirty ? <span className="dot" title="Unsaved changes" /> : null}
              {label}
            </button>
            <button className="tab-close" onClick={() => closeFont(id)} title="Close (Ctrl+W)" aria-label={`Close ${label}`}>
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
  const recent = useRecent((s) => s.fonts);
  const [version, setVersion] = useState("");
  const now = Date.now();
  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <header className="welcome-head">
          <AppMark className="welcome-mark" />
          <div>
            <h1>BilicFont Editor</h1>
            <p>{version ? `Version ${version}` : "\u00a0"}</p>
          </div>
        </header>

        <div className="welcome-columns">
          <section aria-labelledby="welcome-start">
            <h2 id="welcome-start">Start</h2>
            <button className="welcome-action" onClick={newFont} disabled={!ready}>
              <FilePlus aria-hidden="true" />
              <span>
                <b>New font</b>
                <small>An empty font; pick a character set to begin with</small>
              </span>
              <kbd>Ctrl+N</kbd>
            </button>
            <button className="welcome-action" onClick={openFont} disabled={!ready}>
              <FolderOpen aria-hidden="true" />
              <span>
                <b>Open font…</b>
                <small>A .bfp project, .sfd, .otf, .ttf, .woff, .woff2, .ufo, or a .designspace family</small>
              </span>
              <kbd>Ctrl+O</kbd>
            </button>
          </section>

          <section aria-labelledby="welcome-recent">
            <h2 id="welcome-recent">
              Recent
              {recent.length ? (
                <button className="link" onClick={() => useRecent.getState().clear()}>Clear</button>
              ) : null}
            </h2>
            {recent.length ? (
              <ul className="welcome-recent">
                {recent.map((f) => (
                  <li key={f.path}>
                    <button className="welcome-recent-open" onClick={() => openFontAt(f.path)} disabled={!ready} title={f.path}>
                      <b>{f.name}</b>
                      <small>{folderOf(f.path)}</small>
                      <time dateTime={new Date(f.at).toISOString()}>{ago(f.at, now)}</time>
                    </button>
                    <button className="welcome-recent-forget" onClick={() => useRecent.getState().forget(f.path)} title="Remove from the list (the file stays)" aria-label={`Remove ${f.name} from the list`}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="welcome-none">Fonts you open or save show up here.</p>
            )}
          </section>
        </div>

        <footer className="welcome-keys" aria-label="Handy shortcuts">
          <span><kbd>Ctrl+K</kbd> Command palette</span>
          <span><kbd>Ctrl+/</kbd> All shortcuts</span>
        </footer>
      </div>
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
      useApp.setState({ docs: {}, order: [], activeId: null, selectedGlyph: null, selection: [], selectionAnchor: null });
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

function AiStatus() {
  const running = useApp((s) => s.aiRunning);
  const activity = useApp((s) => s.aiActivity);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(t);
  }, []);
  if (!running && !activity) return null;
  if (!activity) return <span className="seg">AI access on</span>;
  const secs = Math.max(0, Math.round((Math.max(now, activity.at) - activity.at) / 1000));
  const ago = secs < 20 ? "just now" : secs < 3600 ? `${Math.round(secs / 60) || 1} min ago` : "a while ago";
  return (
    <span className="seg ai-activity" title="The last change an AI app made over MCP. Undo reverts it.">
      {activity.client}: {activity.text} ({ago})
    </span>
  );
}

function VersionStatus() {
  const appVersion = useUpdater((s) => s.appVersion);
  const checkNow = useUpdater((s) => s.checkNow);
  if (!appVersion) return null;
  return (
    <button className="seg seg-button" onClick={() => checkNow(true)} title="Check for updates">
      Version {appVersion}
    </button>
  );
}

/** While a glyph is open: the tool and what it does, the pointer, the selection, and snapping and zoom. */
function EditorStatusSegs() {
  const st = useEditorBus((s) => s.status);
  const snap = useEditorBus((s) => s.snap);
  const grid = useEditorBus((s) => s.grid);
  const gridStep = useEditorBus((s) => s.gridStep);
  const toggleSnap = useEditorBus((s) => s.toggleSnap);
  const toggleGrid = useEditorBus((s) => s.toggleGrid);
  const preview = useEditorBus((s) => s.preview);
  const togglePreview = useEditorBus((s) => s.togglePreview);
  if (!st) return null;
  // The toggles leave keyboard focus on the canvas, so tool shortcuts keep working after a click.
  return (
    <>
      <span className="seg seg-tool" title={st.hint}>
        <b>{st.tool}</b>
        <span className="seg-hint">{st.hint}</span>
      </span>
      <span className="seg seg-num" title="Pointer position in font units">
        {st.cursor ? `x ${st.cursor.x}  y ${st.cursor.y}` : "x –  y –"}
      </span>
      {st.selection ? (
        <span className="seg">
          {st.selection}
          {st.size ? <span className="seg-num">{`${st.size.w} × ${st.size.h}`}</span> : null}
        </span>
      ) : null}
      <span className="status-spacer" />
      <button className={`seg seg-button seg-toggle${preview ? " on" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={togglePreview} aria-pressed={preview} title={`Glyph preview: the glyph filled, without points (${label("view.preview")})`}>
        Preview
      </button>
      <button className={`seg seg-button seg-toggle${snap ? " on" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={toggleSnap} aria-pressed={snap} title={`Snap to points, guides and metrics (${label("view.snap")})`}>
        Snap
      </button>
      <button className={`seg seg-button seg-toggle${grid ? " on" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={toggleGrid} aria-pressed={grid} title={`Snap to grid (${label("view.grid")})`}>
        Grid
      </button>
      {grid ? <GridStepField step={gridStep} /> : null}
      <span className="seg seg-num" title="Zoom">{st.zoom}%</span>
    </>
  );
}

/** The grid spacing, typed in the status bar beside the Grid toggle: Enter or leaving the field sets it. */
function GridStepField({ step }: { step: number }) {
  const [text, setText] = useState(String(step));
  useEffect(() => setText(String(step)), [step]);
  const commit = () => {
    const v = Number(text);
    if (Number.isFinite(v) && v > 0) useEditorBus.getState().setGridStep(v);
    else setText(String(step));
  };
  return (
    <label className="seg seg-grid" title="Grid spacing in font units">
      <input
        className="num"
        value={text}
        inputMode="numeric"
        aria-label="Grid spacing"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(String(step));
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </label>
  );
}

function StatusBar() {
  const status = useApp((s) => s.engineStatus);
  const engine = engineLabel(status, useApp((s) => s.fontforgeVersion));
  const busy = useApp((s) => s.busy);
  const error = useApp((s) => s.error);
  const clearError = useApp((s) => s.clearError);
  return (
    <footer className="statusbar">
      <EditorStatusSegs />
      <span className="seg" title={engine.title}>
        <span className={`engine-dot ${status}`} />
        {engine.text}
      </span>
      <VersionStatus />
      {busy ? <span className="seg">{busy}…</span> : null}
      <AiStatus />
      {error ? (
        <button className="status-error" onClick={clearError} title="Dismiss">
          {error} ×
        </button>
      ) : null}
    </footer>
  );
}

const VIEWS: { id: FontView; label: string; key: string }[] = [
  { id: "glyphs", label: "Glyphs", key: "1" },
  { id: "metrics", label: "Metrics", key: "2" },
  { id: "preview", label: "Preview", key: "3" },
  { id: "features", label: "Features", key: "4" },
  { id: "validation", label: "Validation", key: "5" },
  { id: "design", label: "Design", key: "6" },
];

function ViewTabs({ doc }: { doc: OpenDoc }) {
  const setView = useApp((s) => s.setView);
  return (
    <nav className="view-tabs" role="tablist" aria-label="Font views">
      {VIEWS.map((v) => (
        <button
          key={v.id}
          role="tab"
          aria-selected={doc.view === v.id}
          className={doc.view === v.id ? "on" : ""}
          onClick={() => setView(v.id)}
          title={`${v.label} (Ctrl+${v.key})`}
        >
          {v.label}
        </button>
      ))}
    </nav>
  );
}

export default function App() {
  useEngineConnection();
  useShortcuts();
  useWindowTitle();
  useAutosaveLoop();
  useEngineLog();
  useEffect(() => startUpdateChecks(), []);
  // On Windows a lone Alt (or F10) puts the window into menu mode: the pointer turns into an arrow and the page stops
  // getting mouse moves until the next click, so brush cursors freeze mid-way after Alt+scroll zooming. The app has
  // its own menu bar, so that mode is never wanted.
  useEffect(() => {
    const noMenuMode = (e: KeyboardEvent) => {
      if (e.key === "Alt" || e.key === "F10") e.preventDefault();
    };
    window.addEventListener("keydown", noMenuMode, true);
    window.addEventListener("keyup", noMenuMode, true);
    return () => {
      window.removeEventListener("keydown", noMenuMode, true);
      window.removeEventListener("keyup", noMenuMode, true);
    };
  }, []);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const selectedGlyph = useApp((s) => s.selectedGlyph);
  const openGlyph = useApp((s) => s.openGlyph);
  const aiPanel = useApp((s) => s.aiPanel);

  return (
    <div className="app">
      <MenuBar />
      <ContextMenu />
      <Palette />
      <RecoveryDialog />
      <Toolbar />
      <EngineBanner />
      <Tabs />
      <main className={`workspace${doc ? (aiPanel ? " with-ai" : "") : " empty"}`}>
        {doc ? (
          <>
            <div className="doc-pane">
            <GlyphTabs doc={doc} />
            {doc.editing ? (
              <ErrorBoundary
                key={`${doc.summary.id}/${doc.editing}`}
                what={`The glyph ${doc.editing}`}
                back={{ label: "Back to glyphs", onClick: () => useApp.getState().closeGlyph() }}
              >
                <GlyphEditor doc={doc} glyphName={doc.editing} />
              </ErrorBoundary>
            ) : (
              <div className="font-window">
                <ViewTabs doc={doc} />
                <ErrorBoundary
                  key={`${doc.summary.id}/${doc.view}`}
                  what={doc.view === "glyphs" ? "The glyph grid" : `The ${doc.view[0].toUpperCase()}${doc.view.slice(1)} view`}
                  back={doc.view === "glyphs" ? undefined : { label: "Back to glyphs", onClick: () => useApp.getState().setView("glyphs") }}
                >
                {doc.view === "metrics" ? (
                  <MetricsView key={doc.summary.id} doc={doc} />
                ) : doc.view === "preview" ? (
                  <PreviewView key={doc.summary.id} doc={doc} />
                ) : doc.view === "features" ? (
                  <FeaturesView key={doc.summary.id} doc={doc} />
                ) : doc.view === "validation" ? (
                  <ValidationView key={doc.summary.id} doc={doc} />
                ) : doc.view === "design" ? (
                  <DesignView key={doc.summary.id} doc={doc} />
                ) : (
                  <GlyphGrid grid={doc.grid} onOpen={openGlyph} />
                )}
                </ErrorBoundary>
              </div>
            )}
            </div>
            {aiPanel ? (
              <ErrorBoundary key={`ai/${doc.summary.id}`} what="The AI panel" compact>
                <AiPanel doc={doc} />
              </ErrorBoundary>
            ) : null}
            <ErrorBoundary key={`dock/${doc.summary.id}`} what="The side panels" compact>
              <Dock doc={doc} selectedGlyph={doc.editing ?? selectedGlyph} />
            </ErrorBoundary>
          </>
        ) : (
          <Welcome />
        )}
      </main>
      <StatusBar />
      <ExportDialog />
      <SaveWorkspaceDialog />
      <GlyphDialog />
      <SpacingDialog />
      <HintsDialog />
      <HintReviewDialog />
      <InstructionsDialog />
      <GridFitDialog />
      <OtherTablesDialog />
      <VerticalDialog />
      <HistogramDialog />
      <FontInfoDialog />
      <GlyphInfoDialog />
      <GlyphsTransformDialog />
      <DistortDialog />
      <InsertTextDialog />
      <SimplifyDialog />
      <LayerToolsDialog />
      <BetweenFontsDialog />
      <ImportOutlinesDialog />
      <ProofDialog />
      <TtcDialog />
      <DependentsDialog />
      <CombinationsDialog />
      <PreferencesDialog />
      <WarningsDialog />
      <GuideDialog />
      <StyleDialog />
      <CidDialog />
      <CmapDialog />
      <GotoDialog />
      <FindReplaceDialog />
      <SelectByNameDialog />
      <MassRenameDialog />
      <AddGlyphsDialog />
      <AiDialog />
      <UpdateDialog />
      <AboutDialog />
    </div>
  );
}
