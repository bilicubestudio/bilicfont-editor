// Colors panel (M16.2): the font's palettes, and the colour layers of the glyph at hand. Each layer is a glyph of its
// own (A.color0, A.color1, ...) painted with one palette colour; a click on a layer opens it in the editor.
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from "lucide-react";
import { engine, type ColorInfo, type History } from "../engine";
import { cssColor, joinColor, layerOwner, splitColor, withColor, withNewColor, withNewPalette, withoutPalette } from "../colorLayers";
import { useApp, type OpenDoc } from "../store";
import { useColorInfo, useColorView } from "../colorView";
import NumberField from "./NumberField";

const NEW_COLOR = "#E0533DFF";

export function ColorsPanel({ doc, selectedGlyph }: { doc: OpenDoc; selectedGlyph: string | null }) {
  const fontId = doc.summary.id;
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  // The palettes and layers are shared with the grid and the editor; the palette shown here is the one they use.
  const info = useColorInfo((s) => s.byFont[fontId] ?? null);
  const setInfo = (i: ColorInfo) => useColorInfo.getState().put(fontId, i);
  const palette = useColorView((s) => s.palette);
  const setPalette = useColorView((s) => s.setPalette);
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    useColorInfo.getState().load(fontId);
  }, [fontId, doc.changes]);

  const apply = (label: string, task: () => Promise<ColorInfo & { history: History }>) =>
    run(label, task).then((r) => {
      if (!r) return r;
      setInfo(r);
      setHistory(fontId, r.history);
      return r;
    });

  if (!info) return <div className="dock-hint">…</div>;
  const palettes = info.palettes;
  const shown = Math.min(palette, Math.max(0, palettes.length - 1));
  const colors = palettes[shown] ?? [];
  const pick = picked !== null && picked < colors.length ? picked : null;
  const setPalettes = (next: string[][], label = "Changing the palettes") => apply(label, () => engine.setPalettes(fontId, next));

  const owner = layerOwner(info, selectedGlyph);
  const base = owner ? owner.base : selectedGlyph;
  const stack = base ? info.layers[base] ?? [] : [];

  return (
    <div className="dock-rows colors">
      <section className="colors-section">
        <div className="colors-head">
          <span className="dock-sub">Palette</span>
          {palettes.length ? (
            <select value={shown} onChange={(e) => setPalette(Number(e.target.value))} aria-label="Palette shown" title="The palette colour glyphs are shown in">
              {palettes.map((_, i) => (
                <option key={i} value={i}>
                  Palette {i + 1}
                </option>
              ))}
            </select>
          ) : null}
          <button className="icon" title="New palette, a copy of this one" aria-label="New palette" onClick={() => setPalettes(withNewPalette(palettes, shown)).then((r) => r && setPalette(r.palettes.length - 1))}>
            <Copy size={14} strokeWidth={1.5} />
          </button>
          <button className="icon" title="Delete this palette" aria-label="Delete palette" disabled={palettes.length < 2} onClick={() => setPalettes(withoutPalette(palettes, shown)).then(() => setPalette(0))}>
            <Trash2 size={14} strokeWidth={1.5} />
          </button>
        </div>
        {colors.length ? (
          <div className="swatches" role="listbox" aria-label="Palette colours">
            {colors.map((c, i) => (
              <button
                key={i}
                role="option"
                aria-selected={pick === i}
                className={`swatch${pick === i ? " on" : ""}`}
                title={`Colour ${i + 1}: ${c}`}
                onClick={() => setPicked(pick === i ? null : i)}
              >
                <span style={{ background: cssColor(c) }} />
              </button>
            ))}
            <button className="swatch add" title="Add a colour to every palette" aria-label="Add colour" onClick={() => setPalettes(withNewColor(palettes, NEW_COLOR)).then((r) => r && setPicked(r.palettes[0].length - 1))}>
              <Plus size={14} strokeWidth={1.5} />
            </button>
          </div>
        ) : (
          <p className="dock-hint">No palette yet. Adding a colour layer starts one; or start it here.</p>
        )}
        {!colors.length ? (
          <button className="panel-action" onClick={() => setPalettes(withNewColor(palettes, NEW_COLOR))}>
            <Plus /> New palette
          </button>
        ) : null}
        {pick !== null ? (
          <ColorEditor
            key={`${shown}/${pick}`}
            index={pick}
            hex={colors[pick]}
            onChange={(hex) => setPalettes(withColor(palettes, shown, pick, hex), "Changing a colour")}
            onRemove={() => apply("Removing a colour", () => engine.removeColor(fontId, pick)).then((r) => r && setPicked(null))}
          />
        ) : null}
      </section>

      <section className="colors-section">
        <div className="colors-head">
          <span className="dock-sub">{base ? `Layers of ${base}` : "Layers"}</span>
        </div>
        {!base ? (
          <p className="dock-hint">Select a glyph to give it colour layers.</p>
        ) : (
          <>
            {stack.length ? (
              <ol className="color-layers" aria-label={`Colour layers of ${base}, top first`}>
                {stack
                  .map((layer, i) => ({ layer, i }))
                  .reverse()
                  .map(({ layer, i }) => (
                    <li key={layer.glyph} className={`color-layer${selectedGlyph === layer.glyph ? " on" : ""}${layer.missing ? " missing" : ""}`}>
                      <span className="layer-swatch" style={{ background: layer.color === null ? "var(--ink)" : cssColor(colors[layer.color] ?? "") }} />
                      <select
                        value={layer.color ?? -1}
                        aria-label={`Colour of ${layer.glyph}`}
                        title={layer.color === null ? "Text colour" : `Colour ${layer.color + 1}`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          apply("Changing a layer's colour", () => engine.setLayerColor(fontId, base, i, v < 0 ? null : v));
                        }}
                      >
                        <option value={-1}>Text</option>
                        {colors.map((_, j) => (
                          <option key={j} value={j}>
                            {j + 1}
                          </option>
                        ))}
                      </select>
                      <button
                        className="link layer-name"
                        disabled={layer.missing}
                        title={layer.missing ? `${layer.glyph} is no longer in the font` : `Edit ${layer.glyph}`}
                        onClick={() => useApp.getState().openGlyph(layer.glyph)}
                      >
                        {layer.glyph}
                      </button>
                      <button className="icon" title="Move up" aria-label={`Move ${layer.glyph} up`} disabled={i === stack.length - 1} onClick={() => apply("Reordering layers", () => engine.moveColorLayer(fontId, base, i, i + 1))}>
                        <ArrowUp size={13} strokeWidth={1.5} />
                      </button>
                      <button className="icon" title="Move down" aria-label={`Move ${layer.glyph} down`} disabled={i === 0} onClick={() => apply("Reordering layers", () => engine.moveColorLayer(fontId, base, i, i - 1))}>
                        <ArrowDown size={13} strokeWidth={1.5} />
                      </button>
                      <button className="icon" title="Remove this layer and its glyph" aria-label={`Remove ${layer.glyph}`} onClick={() => apply("Removing a layer", () => engine.removeColorLayer(fontId, base, i))}>
                        <Trash2 size={13} strokeWidth={1.5} />
                      </button>
                    </li>
                  ))}
              </ol>
            ) : (
              <p className="dock-hint">{base} has no colour layers: it is drawn in the text colour. Each layer you add is a glyph of its own, drawn in one colour.</p>
            )}
            <div className="panel-actions">
              <button onClick={() => apply("Adding a colour layer", () => engine.addColorLayer(fontId, base, { copyOutline: true })).then((r) => r && "layer" in r && useApp.getState().openGlyph((r as { layer: string }).layer))}>
                <Copy /> Layer from outline
              </button>
              <button onClick={() => apply("Adding a colour layer", () => engine.addColorLayer(fontId, base)).then((r) => r && "layer" in r && useApp.getState().openGlyph((r as { layer: string }).layer))}>
                <Plus /> Empty layer
              </button>
            </div>
            {owner ? <p className="dock-hint">Editing layer {owner.index + 1} of {base}; the other layers show behind it.</p> : null}
          </>
        )}
      </section>
    </div>
  );
}

/** One palette colour: a picker, its opacity, and Remove. The picker applies when its dialog closes. */
function ColorEditor({ index, hex, onChange, onRemove }: { index: number; hex: string; onChange: (hex: string) => void; onRemove: () => void }) {
  const { rgb, opacity } = splitColor(hex);
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef({ opacity, onChange });
  latest.current = { opacity, onChange };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // React's onChange fires on every move of the picker; the native change event fires once, when it is closed.
    const done = () => el.value.toLowerCase() !== rgb && latest.current.onChange(joinColor(el.value, latest.current.opacity));
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, [rgb]);
  return (
    <div className="color-editor">
      <span className="dock-sub">Colour {index + 1}</span>
      <input ref={ref} type="color" defaultValue={rgb} aria-label={`Colour ${index + 1}`} />
      <NumberField value={opacity} title="Opacity (%)" onCommit={(v) => onChange(joinColor(rgb, v))} />
      <span className="unit">%</span>
      <button className="icon" title="Remove this colour from every palette" aria-label="Remove colour" onClick={onRemove}>
        <Trash2 size={14} strokeWidth={1.5} />
      </button>
    </div>
  );
}
