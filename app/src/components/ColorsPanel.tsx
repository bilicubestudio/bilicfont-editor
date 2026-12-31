// Colors panel (M16.2): the font's palettes, and the colour layers of the glyph at hand. Each layer is a glyph of its
// own (A.color0, A.color1, ...) painted with one palette colour, or a gradient between palette colours (M16.5); a click
// on a layer opens it in the editor.
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Plus, Trash2, X } from "lucide-react";
import { engine, type ColorInfo, type ColorLayer, type History, type LayerPaint } from "../engine";
import { cssColor, joinColor, layerOwner, paintCss, reshape, splitColor, stopColor, withColor, withNewColor, withNewPalette, withNewStop, withoutPalette } from "../colorLayers";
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
  // The layer whose gradient is shown for editing: the one just given a gradient, else the one open in the editor.
  const [graded, setGraded] = useState<{ base: string; glyph: string } | null>(null);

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
  const gradIndex = (() => {
    const at = graded && graded.base === base ? stack.findIndex((l) => l.glyph === graded.glyph) : -1;
    if (at >= 0 && stack[at].paint) return at;
    return owner && stack[owner.index]?.paint ? owner.index : -1;
  })();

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
                      <button
                        className="layer-swatch"
                        style={{ background: layer.paint ? paintCss(layer.paint, colors) : stopColor(colors, layer.color) }}
                        title={layer.paint ? "Edit this gradient" : layerTitle(layer)}
                        aria-label={layer.paint ? `Edit the gradient of ${layer.glyph}` : layerTitle(layer)}
                        disabled={!layer.paint}
                        onClick={() => setGraded({ base, glyph: layer.glyph })}
                      />
                      <select
                        value={layer.paint ? layer.paint.type : String(layer.color ?? -1)}
                        aria-label={`Fill of ${layer.glyph}`}
                        title={layerTitle(layer)}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "linear" || v === "radial") {
                            // A gradient across the layer's outline, from its colour to the next.
                            setGraded({ base, glyph: layer.glyph });
                            apply("Giving a layer a gradient", () => engine.setLayerPaint(fontId, base, i, layer.paint ? reshape(layer.paint, v) : { type: v }));
                            return;
                          }
                          const c = Number(v);
                          apply("Changing a layer's colour", async () => {
                            if (layer.paint) await engine.setLayerPaint(fontId, base, i, null);
                            return engine.setLayerColor(fontId, base, i, c < 0 ? null : c);
                          });
                        }}
                      >
                        <option value={-1}>Text</option>
                        {colors.map((_, j) => (
                          <option key={j} value={j}>
                            {j + 1}
                          </option>
                        ))}
                        <option value="linear">Linear</option>
                        <option value="radial">Radial</option>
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
            {gradIndex >= 0 && stack[gradIndex].paint ? (
              <GradientEditor
                key={stack[gradIndex].glyph}
                layer={stack[gradIndex]}
                paint={stack[gradIndex].paint!}
                colors={colors}
                onChange={(p) => apply("Changing a gradient", () => engine.setLayerPaint(fontId, base, gradIndex, p))}
              />
            ) : null}
            {owner ? <p className="dock-hint">Editing layer {owner.index + 1} of {base}; the other layers show behind it.</p> : null}
          </>
        )}
      </section>
    </div>
  );
}

function layerTitle(layer: ColorLayer) {
  if (layer.paint) return `${layer.paint.type === "linear" ? "Linear" : "Radial"} gradient (COLR version 1 and SVG)`;
  return layer.color === null ? "Text colour" : `Colour ${layer.color + 1}`;
}

/** A layer's gradient: its stops (colour and place along the gradient) and where it runs, in font units. */
function GradientEditor({ layer, paint, colors, onChange }: { layer: ColorLayer; paint: LayerPaint; colors: string[]; onChange: (p: LayerPaint) => void }) {
  const setStop = (k: number, change: Partial<{ offset: number; color: number | null }>) =>
    onChange({ ...paint, stops: paint.stops.map((s, j) => (j === k ? { ...s, ...change } : s)) });
  const point = (v: [number, number], k: 0 | 1, n: number): [number, number] => (k === 0 ? [n, v[1]] : [v[0], n]);
  return (
    <div className="gradient-editor" aria-label={`Gradient of ${layer.glyph}`}>
      <div className="colors-head">
        <span className="dock-sub">{paint.type === "linear" ? "Linear" : "Radial"} gradient of {layer.glyph}</span>
      </div>
      <div className="gradient-bar" style={{ background: paintCss(paint, colors, true) }} />
      <ol className="gradient-stops" aria-label="Stops">
        {paint.stops.map((s, k) => (
          <li key={k}>
            <span className="layer-swatch" style={{ background: stopColor(colors, s.color) }} />
            <select value={s.color ?? -1} aria-label={`Colour of stop ${k + 1}`} onChange={(e) => setStop(k, { color: Number(e.target.value) < 0 ? null : Number(e.target.value) })}>
              <option value={-1}>Text</option>
              {colors.map((_, j) => (
                <option key={j} value={j}>
                  {j + 1}
                </option>
              ))}
            </select>
            <NumberField value={Math.round(s.offset * 100)} title={`Place of stop ${k + 1} along the gradient (%)`} onCommit={(v) => setStop(k, { offset: Math.min(100, Math.max(0, v)) / 100 })} />
            <span className="unit">%</span>
            <button className="icon" title="Remove this stop" aria-label={`Remove stop ${k + 1}`} disabled={paint.stops.length <= 2} onClick={() => onChange({ ...paint, stops: paint.stops.filter((_, j) => j !== k) })}>
              <X size={13} strokeWidth={1.5} />
            </button>
          </li>
        ))}
      </ol>
      <div className="gradient-points">
        {paint.type === "linear" ? (
          <>
            <span>Start</span>
            <NumberField label="X" value={paint.start[0]} onCommit={(n) => onChange({ ...paint, start: point(paint.start, 0, n) })} />
            <NumberField label="Y" value={paint.start[1]} onCommit={(n) => onChange({ ...paint, start: point(paint.start, 1, n) })} />
            <span>End</span>
            <NumberField label="X" value={paint.end[0]} onCommit={(n) => onChange({ ...paint, end: point(paint.end, 0, n) })} />
            <NumberField label="Y" value={paint.end[1]} onCommit={(n) => onChange({ ...paint, end: point(paint.end, 1, n) })} />
          </>
        ) : (
          <>
            <span>Centre</span>
            <NumberField label="X" value={paint.center[0]} onCommit={(n) => onChange({ ...paint, center: point(paint.center, 0, n) })} />
            <NumberField label="Y" value={paint.center[1]} onCommit={(n) => onChange({ ...paint, center: point(paint.center, 1, n) })} />
            <span>Radius</span>
            <NumberField value={paint.radius} title="Radius" onCommit={(n) => n > 0 && onChange({ ...paint, radius: n })} />
          </>
        )}
      </div>
      <div className="panel-actions">
        <button disabled={paint.stops.length >= 16} onClick={() => onChange(withNewStop(paint))}>
          <Plus /> Add stop
        </button>
      </div>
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
