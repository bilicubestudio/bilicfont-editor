// The glyph editor's link to the other masters of the family (M15.3): switch master, see them behind, copy to them.
import { useEffect, useMemo, useState } from "react";
import { Layers2 } from "lucide-react";
import { engine, type Contour } from "../../engine";
import { useFamily } from "../../family";
import { masterLinks, type MasterOutline } from "../../masterOverlay";
import { useApp } from "../../store";

const COPY = "\u0001copy";

/** The family this font is a master of (loaded once if not known yet). */
export function useFontFamily(fontId: string) {
  const fam = useFamily((s) => s.byFont[fontId]);
  useEffect(() => {
    if (fam === undefined) useFamily.getState().load(fontId);
  }, [fam, fontId]);
  return fam ?? null;
}

/** The same glyph in the other open masters, refetched when one of them changes. */
export function useMasterOutlines(fontId: string, glyphName: string, contours: Contour[], on: boolean): MasterOutline[] {
  const fam = useFontFamily(fontId);
  const others = useMemo(() => (fam ? fam.masters.filter((m) => m.fontId && m.fontId !== fontId) : []), [fam, fontId]);
  // A change in another master (an edit, undo, a copy) refetches; the counter of each master is the key.
  const stamp = useApp((s) => others.map((m) => `${m.fontId}:${s.docs[m.fontId!]?.changes ?? -1}`).join(","));
  const [fetched, setFetched] = useState<{ name: string; contours: Contour[] }[]>([]);
  useEffect(() => {
    if (!on || !others.length) {
      setFetched([]);
      return;
    }
    let live = true;
    Promise.all(
      others.map((m) =>
        useApp.getState().docs[m.fontId!]
          ? engine.glyph(m.fontId!, glyphName).then((g) => ({ name: m.name, contours: g.contours })).catch(() => null)
          : Promise.resolve(null),
      ),
    ).then((list) => live && setFetched(list.filter((x): x is { name: string; contours: Contour[] } => !!x)));
    return () => {
      live = false;
    };
  }, [on, others, glyphName, stamp]);
  return useMemo(() => fetched.map((m) => ({ ...m, links: masterLinks(contours, m.contours) })), [fetched, contours]);
}

/** Bar control: which master is being edited, show the others behind, copy this outline to them. */
export function MasterSwitch({ fontId, glyphName, shown, onShown }: { fontId: string; glyphName: string; shown: boolean; onShown: (v: boolean) => void }) {
  const fam = useFontFamily(fontId);
  const docs = useApp((s) => s.docs);
  const run = useApp((s) => s.run);
  if (!fam || fam.masters.length < 2) return null;
  const go = (id: string) => {
    if (id === COPY) {
      run(`Copying ${glyphName} to the other masters`, () => engine.familyCopyGlyph(fam.id, fontId, glyphName));
      return;
    }
    const app = useApp.getState();
    app.setActive(id);
    app.openGlyph(glyphName);
  };
  return (
    <>
      <label className="bar-field" title="Master being edited: the same glyph in another master opens in its place">
        <select value={fontId} aria-label="Master" onChange={(e) => go(e.target.value)}>
          {fam.masters.map((m) => (
            <option key={m.fontId ?? m.name} value={m.fontId ?? ""} disabled={!m.fontId || !docs[m.fontId]}>
              {m.name}
            </option>
          ))}
          <option value={COPY}>Copy outline to other masters</option>
        </select>
      </label>
      <button
        className={`icon${shown ? " active" : ""}`}
        aria-pressed={shown}
        onClick={() => onShown(!shown)}
        title={shown ? "Hide the other masters behind the outline" : "Show the other masters behind the outline, with lines to the matching points"}
        aria-label="Show other masters"
      >
        <Layers2 aria-hidden="true" />
      </button>
    </>
  );
}

/** Ctrl+Alt+Left / Right: the same glyph in the previous or next master. */
export function stepMaster(fontId: string, glyphName: string, step: number) {
  const fam = useFamily.getState().byFont[fontId];
  if (!fam) return false;
  const docs = useApp.getState().docs;
  const open = fam.masters.filter((m) => m.fontId && docs[m.fontId]);
  const i = open.findIndex((m) => m.fontId === fontId);
  if (i < 0 || open.length < 2) return false;
  const next = open[(i + step + open.length) % open.length];
  const app = useApp.getState();
  app.setActive(next.fontId!);
  app.openGlyph(glyphName);
  return true;
}
