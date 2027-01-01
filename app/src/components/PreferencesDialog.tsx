import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useEditorBus } from "../editorBus";
import { actionWith, comboOf, isCustom, keymap, resetBinding, setBinding, type ActionId } from "../editor/keymap";
import { GRID_LABELS, GRID_LINES, useGridView, type GridLabel } from "../gridView";
import { AUTOSAVE_CHOICES, usePrefs, usePrefsDialog, type PrefsTab } from "../prefs";
import { appCombo, editableActions, prettyCombo } from "../shortcuts";
import { useTheme, type Theme } from "../theme";

const TABS: { id: PrefsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "editor", label: "Glyph editor" },
  { id: "grid", label: "Glyph grid" },
  { id: "shortcuts", label: "Shortcuts" },
];

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: () => void; hint?: string }) {
  return (
    <div className="fi-row">
      <span />
      <label className="fi-checkbox" title={hint}>
        <input type="checkbox" checked={checked} onChange={onChange} />
        {label}
      </label>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="fi-row">
      <span>{label}</span>
      <div className="fi-input">{children}</div>
    </div>
  );
}

function General() {
  const theme = useTheme((s) => s.theme);
  const setTheme = useTheme((s) => s.setTheme);
  const prefs = usePrefs();
  return (
    <div className="fi-grid">
      <Row label="Appearance">
        <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </Row>
      <Row label="Autosave">
        <select value={prefs.autosaveMinutes} onChange={(e) => prefs.set({ autosaveMinutes: Number(e.target.value) })}>
          {AUTOSAVE_CHOICES.map((m) => (
            <option key={m} value={m}>
              {m === 0 ? "Only when the app closes" : m === 1 ? "Every minute" : `Every ${m} minutes`}
            </option>
          ))}
        </select>
      </Row>
      <div className="fi-row">
        <span />
        <p className="hint prefs-note">Autosave keeps a copy of each unsaved font in the app's own folder, never over your file.</p>
      </div>
      <Check label="Look for updates when the app starts" checked={prefs.checkUpdates} onChange={() => prefs.set({ checkUpdates: !prefs.checkUpdates })} />
      <Check
        label="Open the Warnings window when the engine reports an error"
        checked={prefs.showWarnings}
        onChange={() => prefs.set({ showWarnings: !prefs.showWarnings })}
      />
    </div>
  );
}

function Editor() {
  const bus = useEditorBus();
  const [step, setStep] = useState(String(bus.gridStep));
  useEffect(() => setStep(String(bus.gridStep)), [bus.gridStep]);
  return (
    <div className="fi-grid">
      <Check label="Snap to points, guides and metrics" checked={bus.snap} onChange={bus.toggleSnap} />
      <Check label="Snap to grid" checked={bus.grid} onChange={bus.toggleGrid} />
      <Row label="Grid step">
        <input
          className="num"
          inputMode="numeric"
          value={step}
          onChange={(e) => setStep(e.target.value)}
          onBlur={() => (Number(step) > 0 ? bus.setGridStep(Number(step)) : setStep(String(bus.gridStep)))}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <span className="hint-inline">font units</span>
      </Row>
      <Check label="Sample letter behind empty glyphs" checked={bus.sample} onChange={bus.toggleSample} />
      <Check label="Bounding box around the selection" checked={bus.boundingBox} onChange={bus.toggleBoundingBox} />
      <Check label="Tunni lines" checked={bus.tunni} onChange={bus.toggleTunni} />
      <Check label="Curvature comb" checked={bus.comb} onChange={bus.toggleComb} />
      <Check label="Hints" checked={bus.hints} onChange={bus.toggleHints} />
      <Check label="Tool preview cards in the tool rail" checked={bus.toolPreviews} onChange={bus.toggleToolPreviews} />
    </div>
  );
}

function Grid() {
  const label = useGridView((s) => s.label);
  const lines = useGridView((s) => s.lines);
  const setLabel = useGridView((s) => s.setLabel);
  const toggleLine = useGridView((s) => s.toggleLine);
  return (
    <div className="fi-grid">
      <Row label="Cell caption">
        <select value={label} onChange={(e) => setLabel(e.target.value as GridLabel)}>
          {GRID_LABELS.map(([id, text]) => (
            <option key={id} value={id}>{text}</option>
          ))}
        </select>
      </Row>
      {GRID_LINES.map(([id, text]) => (
        <Check key={id} label={text} checked={lines[id]} onChange={() => toggleLine(id)} />
      ))}
    </div>
  );
}

/** The glyph editor's keys: click a key, press the new one; Backspace clears it, Esc keeps the old one. */
function Shortcuts() {
  const actions = useMemo(editableActions, []);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [recording, setRecording] = useState<ActionId | null>(null);
  const [find, setFind] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const map = keymap();
  const q = find.trim().toLowerCase();
  const names = new Map(actions.map((a) => [a.id, a.name]));
  const shown = actions.filter((a) => !q || a.name.toLowerCase().includes(q) || map[a.id]?.some((c) => prettyCombo(c).toLowerCase().includes(q)));

  const record = (id: ActionId, e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
    if (e.key === "Escape") return setRecording(null);
    if (e.key === "Backspace" || e.key === "Delete") {
      setBinding(id, null);
      setNote(`${names.get(id)} has no key now.`);
    } else {
      const combo = comboOf(e);
      const app = appCombo(combo);
      if (app) return setNote(`${prettyCombo(combo)} is the app's key for ${app}. Pick another key.`);
      const had = actionWith(combo);
      setBinding(id, combo);
      setNote(had && had !== id ? `${prettyCombo(combo)} moved from ${names.get(had)} to ${names.get(id)}.` : null);
    }
    setRecording(null);
    redraw();
  };

  let group = "";
  return (
    <div className="prefs-keys">
      <div className="prefs-keys-bar">
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an action or a key" aria-label="Find an action or a key" />
        <button
          type="button"
          onClick={() => {
            resetBinding();
            setNote("All keys are back to the defaults.");
            redraw();
          }}
        >
          Reset all keys
        </button>
      </div>
      <p className={`hint prefs-keys-note${note ? " on" : ""}`}>{note ?? "Click a key, then press the new one. Backspace leaves the action without a key."}</p>
      <div className="prefs-keys-list" role="table" aria-label="Glyph editor shortcuts">
        {shown.map((a) => {
          const head = a.group !== group ? (group = a.group) : null;
          const keys = map[a.id] ?? [];
          return (
            <div key={a.id} role="rowgroup">
              {head && <div className="prefs-keys-group">{head}</div>}
              <div className="prefs-keys-row" role="row">
                <span role="cell">{a.name}</span>
                <button
                  type="button"
                  role="cell"
                  className={`prefs-key${recording === a.id ? " recording" : ""}${keys.length ? "" : " none"}`}
                  onClick={() => setRecording(recording === a.id ? null : a.id)}
                  onKeyDown={(e) => recording === a.id && record(a.id, e)}
                  onBlur={() => recording === a.id && setRecording(null)}
                  title="Click, then press the new key"
                >
                  {recording === a.id ? "Press a key…" : keys.length ? keys.map(prettyCombo).join(", ") : "None"}
                </button>
                <button
                  type="button"
                  className="prefs-key-reset"
                  disabled={!isCustom(a.id)}
                  onClick={() => {
                    resetBinding(a.id);
                    setNote(null);
                    redraw();
                  }}
                  title="Back to the default key"
                >
                  Default
                </button>
              </div>
            </div>
          );
        })}
        {!shown.length && <p className="hint">No action or key matches.</p>}
      </div>
    </div>
  );
}

/** Edit > Preferences (Ctrl+,): the app's settings in one place. Changes apply at once and are kept between runs. */
export default function PreferencesDialog() {
  const open = usePrefsDialog((s) => s.open);
  const tab = usePrefsDialog((s) => s.tab);
  const show = usePrefsDialog((s) => s.show);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const resetPage = () => {
    if (tab === "general") {
      usePrefs.getState().reset();
      useTheme.getState().setTheme("light");
    } else if (tab === "editor") {
      const bus = useEditorBus.getState();
      if (!bus.snap) bus.toggleSnap();
      if (bus.grid) bus.toggleGrid();
      bus.setGridStep(10);
      if (!bus.sample) bus.toggleSample();
      if (!bus.boundingBox) bus.toggleBoundingBox();
      if (bus.tunni) bus.toggleTunni();
      if (bus.comb) bus.toggleComb();
      if (bus.hints) bus.toggleHints();
      if (!bus.toolPreviews) bus.toggleToolPreviews();
    } else if (tab === "grid") {
      useGridView.getState().reset();
    }
  };

  return (
    <dialog ref={ref} className="dialog font-info-dialog prefs-dialog" onClose={() => show(false)} aria-labelledby="prefs-title">
      <h2 id="prefs-title">Preferences</h2>
      <div className="fi-body">
        <nav className="fi-tabs" aria-label="Preference sections">
          {TABS.map((t) => (
            <button type="button" key={t.id} className={t.id === tab ? "on" : undefined} aria-current={t.id === tab ? "page" : undefined} onClick={() => show(true, t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <section className="fi-page">
          {tab === "general" ? <General /> : tab === "editor" ? <Editor /> : tab === "grid" ? <Grid /> : <Shortcuts />}
        </section>
      </div>
      <div className="dialog-buttons">
        {tab !== "shortcuts" && (
          <button type="button" className="left" onClick={resetPage}>
            Reset this page
          </button>
        )}
        <button type="button" className="default" onClick={() => show(false)}>
          Close
        </button>
      </div>
    </dialog>
  );
}
