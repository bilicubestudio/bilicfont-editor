// CID > Convert by CMap and Flatten by CMap (M20.6): pick a CMap file (such as UniJIS-UTF32-H from Adobe's
// cmap-resources), see how the glyphs will be placed, then convert or flatten. The engine reads and checks the file
// itself; nothing changes until Convert or Flatten is pressed, and Edit > Undo turns it back.
import { open as openFile } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { cmapLine, cmapPlan } from "../cmap";
import { byCMap } from "../cid";
import { engine, type CMapReport } from "../engine";
import { fileName } from "../imports";
import { useApp } from "../store";

type Mode = "convert" | "flatten";

export const useCmapDialog = create<{ mode: Mode | null; path: string; open: (mode: Mode | null, path?: string) => void }>((set) => ({
  mode: null,
  path: "",
  open: (mode, path = "") => set({ mode, path }),
}));

async function pick(): Promise<string | null> {
  const p = await openFile({
    multiple: false,
    directory: false,
    title: "Choose a CMap file",
    // CMap files have no extension (UniJIS-UTF32-H); some copies end in .cmap or .txt
    filters: [{ name: "All files", extensions: ["*"] }, { name: "CMap files", extensions: ["cmap", "txt"] }],
  });
  return p && !Array.isArray(p) ? p : null;
}

/** The menu items: choose the file, then show the dialog. */
export async function startByCMap(mode: Mode): Promise<void> {
  const path = await pick();
  if (path) useCmapDialog.getState().open(mode, path);
}

export default function CmapDialog() {
  const mode = useCmapDialog((s) => s.mode);
  const path = useCmapDialog((s) => s.path);
  const open = useCmapDialog((s) => s.open);
  const fontId = useApp((s) => s.activeId);
  const ref = useRef<HTMLDialogElement>(null);
  const [report, setReport] = useState<CMapReport | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (mode && !d.open) d.showModal();
    if (!mode && d.open) d.close();
  }, [mode]);

  // How the glyphs would be placed, again for each file chosen.
  useEffect(() => {
    if (!mode || !path || !fontId) return;
    let live = true;
    setReport(null);
    setProblem(null);
    engine
      .cidByCMapPreview(fontId, mode, path)
      .then((r) => live && setReport(r))
      .catch((e: unknown) => {
        if (!live) return;
        const msg = e instanceof Error ? e.message : String(e);
        setProblem(msg.charAt(0).toUpperCase() + msg.slice(1) + (msg.endsWith(".") ? "" : "."));
      });
    return () => {
      live = false;
    };
  }, [mode, path, fontId]);

  const close = () => open(null);
  const again = async () => {
    const p = await pick();
    if (p && mode) open(mode, p);
  };
  const submit = async () => {
    if (!mode || !report || !report.mapped || busy) return;
    setBusy(true);
    const ok = await byCMap(mode, path);
    setBusy(false);
    if (ok) close();
  };
  const title = mode === "flatten" ? "Flatten by CMap" : "Convert by CMap";

  return (
    <dialog ref={ref} className="dialog cmap-dialog" onClose={close} aria-labelledby="cmap-dialog-title">
      <h2 id="cmap-dialog-title">{title}</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="hint">
          {mode === "flatten"
            ? "Turns the CID-keyed font into an ordinary one, and gives each glyph the Unicode values the CMap maps to its CID."
            : "Turns the font into a CID-keyed one ordered by the CMap: each glyph takes the CID its Unicode value maps to, and the font takes the CMap's character collection."}{" "}
          Use a Unicode CMap, such as UniJIS-UTF32-H from Adobe's cmap-resources. Edit → Undo turns it back.
        </p>
        <div className="cmap-file">
          <span className="cmap-file-name" title={path}>{path ? fileName(path) : "No file"}</span>
          <button type="button" onClick={() => void again()}>Choose…</button>
        </div>
        {report ? <p className="cmap-line">{cmapLine(report.cmap)}</p> : null}
        <div className="cmap-plan">
          {problem ? (
            <p className="dialog-warning">{problem}</p>
          ) : report ? (
            cmapPlan(mode ?? "convert", report).map((s, i) => <p key={i} className={i ? "hint" : undefined}>{s}</p>)
          ) : (
            <p className="hint">Reading the CMap…</p>
          )}
        </div>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!report || !report.mapped || busy}>
            {mode === "flatten" ? "Flatten" : "Convert"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
