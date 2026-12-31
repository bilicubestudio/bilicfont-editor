import { useEffect, useRef, useState } from "react";
import { engine, type MetricsKeys, type Preview } from "../engine";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";
import { updateMetrics } from "../actions";
import { proofStrings } from "../kerningList";
import TextLine from "./TextLine";
import { BUILTIN_STRINGS, useMetricsText } from "../metricsText";
import { arrowChange, cursorStops, stepCursor, visibleLabels, type MetricsCursor } from "../metricsLayout";

type Mode = "boxes" | "plain" | "kerning";
const MODES: { id: Mode; label: string }[] = [
  { id: "boxes", label: "Advance boxes" },
  { id: "plain", label: "Plain text" },
  { id: "kerning", label: "Kerning colors" },
];

/** A drag in progress: which edge or gap, the value it started from, and how far it has moved (font units). */
interface Drag {
  what: "kern" | "left" | "right";
  index: number;
  start: number;
  delta: number;
  /** Where the pointer went down, px. */
  x0: number;
  moved: boolean;
}

/** Spacing and kerning on a line of text: sidebearings under each glyph, kerning between pairs. */
export default function MetricsView({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const text = useMetricsText((s) => s.text);
  const setText = useMetricsText((s) => s.setText);
  const saved = useMetricsText((s) => s.strings);
  const [size, setSize] = useState(160);
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem("bilicfont.metricsMode") as Mode) || "boxes");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [cursor, setCursor] = useState<MetricsCursor | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [exceptions, setExceptions] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  // Values sent by keyboard steps that the preview has not caught up with yet, so fast repeats add up.
  const pending = useRef(new Map<string, number>());
  const setHistory = useApp((s) => s.setHistory);
  const selectGlyph = useApp((s) => s.selectGlyph);
  const openGlyph = useApp((s) => s.openGlyph);
  const run = useApp((s) => s.run);

  useEffect(() => localStorage.setItem("bilicfont.metricsMode", mode), [mode]);
  useEffect(() => {
    const line = text.replace(/\n/g, " ");
    let live = true;
    const t = setTimeout(() => {
      engine
        .preview(fontId, line)
        .then((p) => {
          if (!live) return;
          pending.current.clear();
          setPreview(p);
          setFailure(null);
        })
        .catch((e) => { if (live) { setPreview(null); setFailure(String((e as Error).message ?? e)); } });
    }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [fontId, text, doc.summary, doc.changes]);

  const [keys, setKeys] = useState<MetricsKeys | null>(null);
  useEffect(() => {
    let live = true;
    engine.metricsKeys(fontId).then((k) => live && setKeys(k)).catch(() => live && setKeys(null));
    return () => { live = false; };
  }, [fontId, doc.changes]);
  const keyOf = (name: string, side: "left" | "right") => keys?.keys[name]?.[side] ?? null;
  const staleOf = (name: string, side: "left" | "right") => keys?.stale.find((s) => s.glyph === name && s.side === side) ?? null;
  // A side field takes a number or a key (=n, =|o, =H+10); a number on a keyed side drops the key first.
  const commitSide = async (name: string, side: "left" | "right", text: string) => {
    const t = text.trim();
    if (t.startsWith("=")) {
      const r = await run("Metrics key", () => engine.setMetricsKey(fontId, name, side, t));
      if (r) setHistory(fontId, r.history);
      return;
    }
    const v = Number(t);
    if (!t || Number.isNaN(v)) return;
    if (keyOf(name, side)) await run("Metrics key", () => engine.setMetricsKey(fontId, name, side, ""));
    await setSide(name, side, v);
  };

  const refreshHistory = () => engine.history(fontId).then((h) => setHistory(fontId, h));
  const setSide = (name: string, side: "left" | "right", value: number) =>
    run("Changing spacing", () => engine.setSidebearings(fontId, name, { [side]: Math.round(value) })).then(refreshHistory);
  // Kerning goes to the groups when both glyphs are in groups (and have no exception), unless exceptions are on.
  const setKern = (left: string, right: string, value: number) =>
    run("Kerning", () => engine.setKernAt(fontId, left, right, Math.round(value), exceptions)).then((r) => r && setHistory(fontId, r.history));

  const line = preview?.lines[0];
  const k = preview ? size / preview.unitsPerEm : 0;
  const glyphs = line?.glyphs ?? [];
  const selected = cursor?.kind === "glyph" ? cursor.index : null;
  const gap = cursor?.kind === "gap" ? cursor.index : null;
  const sel = selected != null ? glyphs[selected] : null;
  const textHeight = preview ? (preview.ascent + preview.descent) * k : 0;

  // The value an edit changes, and how to write it.
  const valueOf = (what: Drag["what"], i: number): number | null => {
    const g = glyphs[i];
    if (!g?.name) return null;
    return what === "kern" ? g.kern : what === "left" ? g.leftSideBearing ?? null : g.rightSideBearing ?? null;
  };
  const write = (what: Drag["what"], i: number, v: number) => {
    const g = glyphs[i];
    if (!g?.name) return;
    if (what === "kern") {
      const prev = glyphs[i - 1];
      if (prev?.name) return setKern(prev.name, g.name, v);
    } else return setSide(g.name, what, v);
  };
  // While dragging, the value shown is the live one.
  const shownValue = (what: Drag["what"], i: number) => {
    const v = valueOf(what, i);
    if (v == null) return null;
    return drag && drag.what === what && drag.index === i ? Math.round(drag.start + drag.delta) : v;
  };

  // Small numbers sit on the edge or gap they belong to; the selected glyph or gap gets fields to edit.
  const at = (x: number) => x * k;
  const RESERVE = "00000000"; // room a field takes, as a label
  const gaps = glyphs.map((_g, i) => i).filter((i) => i > 0 && glyphs[i].name && glyphs[i - 1]?.name);
  const kernShown = visibleLabels(
    gaps.map((i) => {
      const v = shownValue("kern", i);
      return { x: at(glyphs[i].x), align: "center" as const, text: gap === i ? RESERVE : v ? String(v) : "" };
    }),
    (j) => gaps[j] === gap,
  );
  const named = glyphs.map((_g, i) => i).filter((i) => glyphs[i].name);
  const sideLabel = (i: number, side: "left" | "right") => {
    const v = shownValue(side, i);
    return selected === i ? RESERVE : v == null ? "" : String(v);
  };
  const leftShown = visibleLabels(named.map((i) => ({ x: at(glyphs[i].x) + 2, align: "start" as const, text: sideLabel(i, "left") })), (j) => named[j] === selected);
  const rightShown = visibleLabels(
    named.map((i) => ({ x: at(glyphs[i].x + glyphs[i].width) - 2, align: "end" as const, text: sideLabel(i, "right") })),
    (j) => named[j] === selected,
  );

  const focusStage = () => stageRef.current?.focus({ preventScroll: true });
  const pick = (c: MetricsCursor | null) => {
    setCursor(c);
    if (c?.kind === "glyph") {
      const name = glyphs[c.index]?.name;
      if (name) selectGlyph(name);
    }
  };
  const onGlyph = (i: number, open: boolean) => {
    const name = glyphs[i]?.name;
    if (!name) return;
    pick({ kind: "glyph", index: i });
    focusStage();
    if (open) openGlyph(name);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === "Escape" && cursor) {
      e.preventDefault();
      setCursor(null);
      return;
    }
    const change = arrowChange(cursor, e.key, { alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    if (change && cursor) {
      e.preventDefault();
      const key = `${change.what}:${cursor.index}`;
      const base = pending.current.get(key) ?? valueOf(change.what, cursor.index);
      if (base == null) return;
      const next = base + change.delta;
      pending.current.set(key, next);
      write(change.what, cursor.index, next);
      return;
    }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      pick(stepCursor(cursorStops(glyphs), cursor, e.key === "ArrowLeft" ? -1 : 1));
    }
  };

  // Dragging an edge or a gap: pointer capture keeps the moves coming outside the handle.
  const startDrag = (what: Drag["what"], i: number) => (e: React.PointerEvent) => {
    const v = valueOf(what, i);
    if (v == null || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ what, index: i, start: v, delta: 0, x0: e.clientX, moved: false });
    focusStage();
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag || !k) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 3) return;
    // The left edge moving right leaves less room on the left; everything else grows to the right.
    const units = (drag.what === "left" ? -dx : dx) / k;
    setDrag({ ...drag, delta: e.shiftKey ? units : Math.round(units / 5) * 5, moved: true });
  };
  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (!d.moved) {
      pick(d.what === "kern" ? { kind: "gap", index: d.index } : { kind: "glyph", index: d.index });
      return;
    }
    const v = Math.round(d.start + d.delta);
    if (v !== d.start) write(d.what, d.index, v);
    pick(d.what === "kern" ? { kind: "gap", index: d.index } : { kind: "glyph", index: d.index });
  };
  const dragProps = (what: Drag["what"], i: number) => ({
    onPointerDown: startDrag(what, i),
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: () => setDrag(null),
  });

  // Where the edge being dragged is now, px, for the guide line.
  const dragX = (() => {
    if (!drag || !drag.moved) return null;
    const g = glyphs[drag.index];
    if (!g) return null;
    if (drag.what === "right") return at(g.x + g.width + drag.delta);
    if (drag.what === "left") return at(g.x - drag.delta);
    return at(g.x + drag.delta);
  })();

  // Proof strings for the glyph picked in the line: between controls, then next to every letter.
  const proofs = sel?.name ? proofStrings(sel.name, sel.unicode ?? null) : [];
  const pickString = (v: string) => {
    if (v === "\u0000save") useMetricsText.getState().saveString(text);
    else if (v === "\u0000remove") useMetricsText.getState().removeString(text.trim());
    else if (v.startsWith("\u0001")) setText(proofs[Number(v.slice(1))].text);
    else if (v) setText(v);
  };

  return (
    <section className="metrics-view">
      <div className="overview-bar">
        <input className="search wide" value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to space" title="Type text, or /name for a glyph by name" />
        <select className="bar-select" value="" onChange={(e) => pickString(e.target.value)} aria-label="Spacing strings">
          <option value="">Spacing strings</option>
          {BUILTIN_STRINGS.map((s) => <option key={s} value={s}>{s}</option>)}
          {proofs.length ? <option disabled>──────────</option> : null}
          {proofs.map((p, i) => <option key={`proof:${i}`} value={`\u0001${i}`}>{p.label}</option>)}
          {saved.length ? <option disabled>──────────</option> : null}
          {saved.map((s) => <option key={`mine:${s}`} value={s}>{s}</option>)}
          <option disabled>──────────</option>
          <option value={"\u0000save"} disabled={!text.trim() || saved.includes(text.trim()) || BUILTIN_STRINGS.includes(text.trim())}>Save this text</option>
          <option value={"\u0000remove"} disabled={!saved.includes(text.trim())}>Remove this text</option>
        </select>
        <select className="bar-select" value={mode} onChange={(e) => setMode(e.target.value as Mode)} aria-label="Show" title="How to show the text">
          {MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <label className="bar-check" title="On: kerning edits write a glyph pair (an exception) even when both glyphs are in groups. Off: they change the group kerning">
          <input type="checkbox" checked={exceptions} onChange={(e) => setExceptions(e.target.checked)} /> Exception
        </label>
        {keys?.stale.length ? (
          <button onClick={() => updateMetrics()} title={`${keys.stale.length} sidebearing${keys.stale.length > 1 ? "s" : ""} no longer match their metrics keys (or an accented glyph's base). Apply the keys`}>
            Update metrics ({keys.stale.length})
          </button>
        ) : null}
        {sel?.name ? <span className="count">{sel.name}, width {sel.width}</span> : null}
        <label className="size-control" title="Size">
          <span aria-hidden="true">A</span>
          <input type="range" min={80} max={480} value={size} onChange={(e) => setSize(Number(e.target.value))} />
          <span aria-hidden="true" className="big">A</span>
        </label>
      </div>
      <div className="metrics-stage" ref={stageRef} tabIndex={0} onKeyDown={onKey} aria-label="Spacing line">
        {preview && line ? (
          <div className={`metrics-line mode-${mode}`} style={{ width: Math.max(at(line.width) + 60, 200) }}>
            <div className="metrics-text" style={{ height: textHeight }}>
              <TextLine preview={preview} line={0} size={size} selected={selected} onGlyph={onGlyph} boxes={mode !== "plain"} />
              {mode === "kerning"
                ? gaps.map((i) => {
                    const kern = shownValue("kern", i) ?? 0;
                    if (!kern) return null;
                    const x = at(glyphs[i].x);
                    // The band covers the room kerning took away (red) or added (green).
                    return <div key={`band${i}`} className={`kern-band ${kern < 0 ? "neg" : "pos"}`} style={{ left: Math.min(x, x - at(kern)), width: Math.abs(at(kern)) }} />;
                  })
                : null}
              {named.map((i) => {
                const g = glyphs[i];
                return [
                  <div key={`l${i}`} className="edge-handle" style={{ left: at(g.x) }} title={`Drag to change the left sidebearing of ${g.name}`} {...dragProps("left", i)} />,
                  <div key={`r${i}`} className="edge-handle" style={{ left: at(g.x + g.width) }} title={`Drag to change the right sidebearing of ${g.name}`} {...dragProps("right", i)} />,
                ];
              })}
              {dragX != null ? <div className="drag-guide" style={{ left: dragX }} /> : null}
              {gap != null && glyphs[gap] ? <div className="gap-cursor" style={{ left: at(glyphs[gap].x) }} /> : null}
            </div>
            <div className="metrics-fields kern-fields" title="Kerning between two glyphs: click a gap to change it, or drag it">
              {gaps.map((i, j) => {
                const g = glyphs[i];
                const prev = glyphs[i - 1];
                const v = shownValue("kern", i) ?? 0;
                if (gap === i && !drag) {
                  return (
                    <div key={i} className={`metric-edit kern${g.kern ? " set" : ""}`} style={{ left: at(g.x) }}>
                      <NumberField value={g.kern} onCommit={(n) => setKern(prev.name!, g.name!, n)} title={`Kerning ${prev.name} ${g.name}`} />
                    </div>
                  );
                }
                return (
                  <button
                    key={i}
                    type="button"
                    className={`metric-gap${v ? " set" : ""}${gap === i ? " current" : ""}${g.kernSource === "group" ? " group" : ""}`}
                    style={{ left: at(g.x) }}
                    title={`Kerning ${prev.name} ${g.name}: ${v}${g.kernSource === "group" ? " (from their groups)" : g.kernSource === "pair" && v ? " (glyph pair)" : ""}. Click to edit, drag to change`}
                    {...dragProps("kern", i)}
                  >
                    {v && (kernShown[j] || (drag?.what === "kern" && drag.index === i)) ? v : ""}
                  </button>
                );
              })}
            </div>
            {(["left", "right"] as const).map((side) => (
              <div key={side} className={`metrics-fields side-row ${side}`} title={side === "left" ? "Left sidebearings" : "Right sidebearings"}>
                {named.map((i, j) => {
                  const g = glyphs[i];
                  const value = shownValue(side, i);
                  const x = side === "left" ? at(g.x) : at(g.x + g.width);
                  if (selected === i && !drag) {
                    return (
                      <div key={i} className={`metric-edit side ${side}`} style={{ left: x }}>
                        <SideField
                          value={value ?? null}
                          keyText={keyOf(g.name!, side)}
                          onCommit={(text) => commitSide(g.name!, side, text)}
                          title={`${side === "left" ? "Left" : "Right"} sidebearing of ${g.name}: a number, or a key such as =n, =|o (the other side of o) or =H+10`}
                        />
                      </div>
                    );
                  }
                  const dragging = drag?.what === side && drag.index === i;
                  const shown = (side === "left" ? leftShown : rightShown)[j] || dragging;
                  const key = keyOf(g.name!, side);
                  const stale = staleOf(g.name!, side);
                  return value != null && shown ? (
                    <span
                      key={i}
                      className={`metric-num ${side}${dragging ? " live" : ""}${key ? " keyed" : ""}${stale ? " stale" : ""}`}
                      style={{ left: x }}
                      onClick={() => onGlyph(i, false)}
                      title={`${side === "left" ? "Left" : "Right"} sidebearing of ${g.name}: ${value}${key ? `, key ${key}` : ""}${stale ? ` (the key asks for ${stale.expected}: Update metrics)` : ""}`}
                    >
                      {value}
                    </span>
                  ) : null;
                })}
              </div>
            ))}
            <div className="metrics-fields name-row">
              {named.map((i) => {
                const g = glyphs[i];
                return (
                  <div key={i} className={`metric-name${selected === i ? " selected" : ""}`} style={{ left: at(g.x), width: at(g.width) }} onClick={() => onGlyph(i, false)}>
                    {g.missing ? "missing" : g.name}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid-empty">{failure ?? (text.trim() ? "Laying out…" : "Type some text to see its spacing.")}</div>
        )}
      </div>
      <div className="view-help">
        Under each glyph: its left and right sidebearings, then its name; between glyphs, their kerning. Click a glyph or gap, or move with ← →, then
        Alt+← → changes the kerning (on a gap) or the right sidebearing (on a glyph), Ctrl+← → the left sidebearing; 10 units, 1 with Shift. Drag a
        glyph's edge or a gap to change it. Double-click a glyph to draw it.
      </div>
    </section>
  );
}

/** A sidebearing field that shows the side's key when it has one, and commits the typed text on Enter or blur. */
function SideField({ value, keyText, onCommit, title }: { value: number | null; keyText: string | null; onCommit: (text: string) => void; title: string }) {
  const shown = keyText ?? (value == null ? "" : String(value));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <input
      className={`num${keyText ? " keyed" : ""}`}
      value={text}
      title={title}
      aria-label={title}
      disabled={value == null}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => (text.trim() && text.trim() !== shown ? onCommit(text) : setText(shown))}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(shown);
          (e.target as HTMLInputElement).blur();
        }
        e.stopPropagation();
      }}
    />
  );
}
