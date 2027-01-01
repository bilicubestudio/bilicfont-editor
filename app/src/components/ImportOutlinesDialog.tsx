// File > Import outlines (M19.2): SVG, EPS and PS files into the glyphs their file names name, and
// File > Merge feature info: a .fea file, or the kerning of an .afm/.tfm/.ofm/.pfm file.
import { open as openFile } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { engine, type ImportFile, type LayerInfo } from "../engine";
import { fileName, importMessage, planSummary } from "../imports";
import { useApp } from "../store";

export const useImportOutlines = create<{ fontId: string | null; paths: string[]; open: (fontId: string | null, paths?: string[]) => void }>((set) => ({
  fontId: null,
  paths: [],
  open: (fontId, paths = []) => set({ fontId, paths }),
}));

/** Pick the artwork files, then show where each goes. */
export async function importOutlines() {
  const { activeId } = useApp.getState();
  if (!activeId) return;
  const picked = await openFile({
    multiple: true,
    directory: false,
    title: "Import outlines into glyphs",
    filters: [{ name: "Artwork", extensions: ["svg", "eps", "ps"] }, { name: "All files", extensions: ["*"] }],
  });
  if (!picked) return;
  const paths = Array.isArray(picked) ? picked : [picked];
  if (paths.length) useImportOutlines.getState().open(activeId, paths);
}

/** File > Merge feature info. */
export async function mergeFeatureInfo() {
  const { activeId, run, setHistory } = useApp.getState();
  if (!activeId) return;
  const path = await openFile({
    multiple: false,
    directory: false,
    title: "Merge feature info",
    filters: [
      { name: "Feature and kerning files", extensions: ["fea", "afm", "tfm", "ofm", "pfm"] },
      { name: "All files", extensions: ["*"] },
    ],
  });
  if (!path || Array.isArray(path)) return;
  const r = await run("Merging feature info", () => engine.mergeFeatureFile(activeId, path));
  if (!r) return;
  setHistory(activeId, r.history);
  useApp.setState({ error: `Merged ${fileName(path)}: the font has ${r.lookups.length} lookup${r.lookups.length === 1 ? "" : "s"} now.${r.warnings.length ? " " + r.warnings[0] : ""}` });
}

let last = { layer: "Fore", replace: true, create: true };

export default function ImportOutlinesDialog() {
  const fontId = useImportOutlines((s) => s.fontId);
  const paths = useImportOutlines((s) => s.paths);
  const close = () => useImportOutlines.getState().open(null);
  const doc = useApp((s) => (fontId ? s.docs[fontId] : null));
  const run = useApp((s) => s.run);
  const [v, setV] = useState(last);
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [files, setFiles] = useState<ImportFile[] | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (fontId && !d.open) {
      setV(last);
      setFiles(null);
      d.showModal();
    }
    if (!fontId && d.open) d.close();
  }, [fontId]);

  useEffect(() => {
    if (!fontId) return;
    engine.layers(fontId).then(setLayers).catch(() => setLayers([]));
  }, [fontId]);

  // Where each file would go, again whenever Create missing glyphs changes.
  useEffect(() => {
    if (!fontId || !paths.length) return;
    let live = true;
    engine
      .importOutlines(fontId, paths, { create: v.create, dryRun: true })
      .then((r) => live && setFiles(r.files))
      .catch((e) => live && useApp.setState({ error: String(e?.message ?? e) }));
    return () => {
      live = false;
    };
  }, [fontId, paths, v.create]);

  if (!fontId || !doc) return <dialog ref={ref} className="dialog" />;
  const going = files?.filter((f) => f.glyph).length ?? 0;
  const submit = async () => {
    if (!going) return;
    last = v;
    const r = await run("Importing outlines", () => engine.importOutlines(fontId, paths, { layer: v.layer, replace: v.replace, create: v.create }));
    if (!r) return;
    const { setHistory, bumpRevisions } = useApp.getState();
    if (r.history) setHistory(fontId, r.history);
    if (r.imported?.length) bumpRevisions(fontId, r.imported);
    useApp.setState({ error: importMessage(r) });
    close();
  };

  return (
    <dialog ref={ref} className="dialog import-outlines-dialog" onClose={close} onKeyDown={(e) => e.stopPropagation()} aria-labelledby="io-title">
      <h2 id="io-title">Import outlines</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="hint">
          Each file goes into the glyph its name names: a glyph name (A.svg, f_i.svg), a character (é.svg) or a Unicode value (uni00E9.svg, U+00E9.svg). The
          artboard is the em, its top at the ascent.
        </p>
        {files ? <p className="hint io-summary">{planSummary(files)}</p> : <p className="hint io-summary">Reading the files…</p>}
        {files && (
          <div className="io-files">
          <table className="bf-table">
            <thead>
              <tr><th>File</th><th>Glyph</th></tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.path} className={f.glyph ? undefined : "io-skip"}>
                  <td title={f.path}>{fileName(f.path)}</td>
                  <td>{f.glyph ? <>{f.glyph}{f.create ? <span className="io-new"> new</span> : null}</> : f.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
        <label className="field">
          <span>Into layer</span>
          <select value={v.layer} onChange={(e) => setV({ ...v, layer: e.target.value })}>
            {layers.map((l) => <option key={l.name} value={l.name}>{l.name === "Fore" ? "Fore (foreground)" : l.name === "Back" ? "Back (background)" : l.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>What the glyph keeps</span>
          <select value={v.replace ? "replace" : "add"} onChange={(e) => setV({ ...v, replace: e.target.value === "replace" })}>
            <option value="replace">Nothing: replace its outline</option>
            <option value="add">Its outline: add to it</option>
          </select>
        </label>
        <label className="fi-checkbox bf-check">
          <input type="checkbox" checked={v.create} onChange={(e) => setV({ ...v, create: e.target.checked })} /> Create the glyphs the font does not have
        </label>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!going}>{going ? `Import ${going}` : "Import"}</button>
        </div>
      </form>
    </dialog>
  );
}
