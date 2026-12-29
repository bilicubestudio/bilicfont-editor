import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { engine, type Contour, type GlyphData, type LayerInfo } from "../engine";
import { revisionKey, useApp, type OpenDoc } from "../store";
import {
  bounds,
  clone,
  deleteSelection,
  dragHandle,
  isOn,
  key,
  makeSmooth,
  moveSelection,
  parseKey,
  penAdd,
  penClose,
  penDrag,
  traceContour,
  type PenState,
  type PointKey,
} from "../editor/geometry";

type Tool = "select" | "pen";
interface View {
  scale: number;
  ox: number;
  oy: number;
}
type Drag =
  | { kind: "move"; sx: number; sy: number; base: Contour[]; moved: boolean }
  | { kind: "handle"; ci: number; pi: number; base: Contour[]; moved: boolean }
  | { kind: "marquee"; sx: number; sy: number; ex: number; ey: number; additive: boolean }
  | { kind: "pan"; sx: number; sy: number; ox: number; oy: number }
  | { kind: "width"; base: number }
  | { kind: "pen"; sx: number; sy: number; dragging: boolean };

const HIT = 7; // px
const NO_PEN: PenState = { contour: -1, out: null };

function css(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export default function GlyphEditor({ doc, glyphName }: { doc: OpenDoc; glyphName: string }) {
  const fontId = doc.summary.id;
  const { ascent, descent, unitsPerEm, xHeight, capHeight } = doc.summary;
  const closeGlyph = useApp((s) => s.closeGlyph);
  const setHistory = useApp((s) => s.setHistory);
  const revision = useApp((s) => s.revisions[revisionKey(fontId, glyphName)] ?? 0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);

  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [layer, setLayer] = useState("Fore");
  const [data, setData] = useState<GlyphData | null>(null);
  const [contours, setContours] = useState<Contour[]>([]);
  const [width, setWidth] = useState(0);
  const [sel, setSel] = useState<Set<PointKey>>(new Set());
  const [tool, setTool] = useState<Tool>("select");
  const [pen, setPen] = useState<PenState>(NO_PEN);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const commitChain = useRef<Promise<unknown>>(Promise.resolve());

  // -- loading ------------------------------------------------------------------
  const load = useCallback(
    async (keepSelection: boolean) => {
      try {
        const g = await engine.glyph(fontId, glyphName, layer);
        setData(g);
        setContours(g.contours);
        setWidth(g.width);
        setHistory(fontId, g.history);
        setPen(NO_PEN);
        setSel((s) => (keepSelection ? new Set([...s].filter((k) => {
          const [ci, pi] = parseKey(k);
          return !!g.contours[ci]?.points[pi];
        })) : new Set()));
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    },
    [fontId, glyphName, layer, setHistory],
  );

  useEffect(() => {
    engine.layers(fontId).then(setLayers).catch(() => setLayers([]));
  }, [fontId]);
  useEffect(() => {
    load(false);
  }, [load]);
  const firstRevision = useRef(revision);
  useEffect(() => {
    if (revision !== firstRevision.current) load(true);
  }, [revision, load]);

  // -- view ---------------------------------------------------------------------
  const fit = useCallback(() => {
    if (!size.w || !size.h) return;
    const span = ascent + descent;
    const w = Math.max(width, unitsPerEm * 0.4);
    const scale = Math.min((size.h * 0.78) / span, (size.w * 0.7) / w);
    const center = (ascent - descent) / 2;
    setView({ scale, ox: size.w / 2 - (width / 2) * scale, oy: size.h / 2 + center * scale });
  }, [size, ascent, descent, width, unitsPerEm]);

  const fitted = useRef(false);
  useEffect(() => {
    if (!fitted.current && size.w && data) {
      fitted.current = true;
      fit();
    }
  }, [size, data, fit]);
  useEffect(() => {
    fitted.current = false;
  }, [glyphName]);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toFont = useCallback(
    (sx: number, sy: number) => (view ? { x: (sx - view.ox) / view.scale, y: (view.oy - sy) / view.scale } : { x: 0, y: 0 }),
    [view],
  );

  // Wheel zoom around the cursor (non-passive so the page doesn't scroll).
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      setView((v) => {
        if (!v) return v;
        const scale = Math.min(40, Math.max(0.01, v.scale * Math.exp(-e.deltaY * 0.0015)));
        const k = scale / v.scale;
        return { scale, ox: cx - (cx - v.ox) * k, oy: cy - (cy - v.oy) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (k: number) =>
    setView((v) => (v ? { scale: v.scale * k, ox: size.w / 2 - (size.w / 2 - v.ox) * k, oy: size.h / 2 - (size.h / 2 - v.oy) * k } : v));

  // -- committing ---------------------------------------------------------------
  const commit = useCallback(
    (next: Contour[], label: string) => {
      setContours(next);
      commitChain.current = commitChain.current.then(async () => {
        try {
          const g = await engine.setOutline(fontId, glyphName, next, { layer, label });
          setData(g);
          setHistory(fontId, g.history);
          // Quadratic layers convert cubic input, so take the engine's points when the shape of the data changed.
          const sameShape =
            g.contours.length === next.length && g.contours.every((c, i) => c.points.length === next[i].points.length);
          if (!sameShape) setContours(g.contours);
        } catch (err) {
          useApp.setState({ error: err instanceof Error ? err.message : String(err) });
          load(false);
        }
      });
    },
    [fontId, glyphName, layer, setHistory, load],
  );

  const commitWidth = useCallback(
    (value: number) => {
      const w = Math.max(0, Math.round(value));
      setWidth(w);
      commitChain.current = commitChain.current.then(async () => {
        try {
          const g = await engine.setWidth(fontId, glyphName, w);
          setHistory(fontId, g.history);
        } catch (err) {
          useApp.setState({ error: err instanceof Error ? err.message : String(err) });
        }
      });
    },
    [fontId, glyphName, setHistory],
  );

  // -- hit testing --------------------------------------------------------------
  const hitPoint = useCallback(
    (sx: number, sy: number): [number, number] | null => {
      if (!view) return null;
      let best: [number, number] | null = null;
      let bestD = HIT;
      contours.forEach((c, ci) =>
        c.points.forEach((p, pi) => {
          const d = Math.hypot(view.ox + p.x * view.scale - sx, view.oy - p.y * view.scale - sy);
          // Prefer on-curve points when a handle sits on top of its anchor.
          if (d < bestD || (d === bestD && isOn(p))) {
            bestD = d;
            best = [ci, pi];
          }
        }),
      );
      return best;
    },
    [contours, view],
  );

  const pos = (e: React.MouseEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  };

  // -- mouse --------------------------------------------------------------------
  const onMouseDown = (e: React.MouseEvent) => {
    if (!view) return;
    canvasRef.current?.focus();
    const { sx, sy } = pos(e);
    if (e.button === 1 || spaceDown) {
      setDrag({ kind: "pan", sx, sy, ox: view.ox, oy: view.oy });
      return;
    }
    if (e.button !== 0) return;
    const hit = hitPoint(sx, sy);
    const f = toFont(sx, sy);

    if (tool === "pen") {
      const active = contours[pen.contour];
      if (active && !active.closed && hit && hit[0] === pen.contour && hit[1] === 0 && active.points.length > 1) {
        const r = penClose(contours, pen);
        setPen(r.pen);
        commit(r.contours, "Close contour");
        return;
      }
      if (pen.contour < 0 && hit) {
        // Continue an open contour from its last point.
        const c = contours[hit[0]];
        if (!c.closed && hit[1] === c.points.length - 1) {
          setPen({ contour: hit[0], out: null });
          return;
        }
      }
      const r = penAdd(contours, pen, f.x, f.y);
      setContours(r.contours);
      setPen(r.pen);
      setSel(new Set([key(r.pen.contour, r.contours[r.pen.contour].points.length - 1)]));
      setDrag({ kind: "pen", sx, sy, dragging: false });
      return;
    }

    if (hit) {
      const k = key(...hit);
      let next = new Set(sel);
      if (e.shiftKey) {
        if (next.has(k)) {
          next.delete(k);
          setSel(next);
          return;
        }
        next.add(k);
      } else if (!next.has(k)) {
        next = new Set([k]);
      }
      setSel(next);
      const p = contours[hit[0]].points[hit[1]];
      if (!isOn(p) && next.size === 1) setDrag({ kind: "handle", ci: hit[0], pi: hit[1], base: contours, moved: false });
      else setDrag({ kind: "move", sx, sy, base: contours, moved: false });
      return;
    }
    if (Math.abs(sx - (view.ox + width * view.scale)) <= 4) {
      setDrag({ kind: "width", base: width });
      return;
    }
    if (!e.shiftKey) setSel(new Set());
    setDrag({ kind: "marquee", sx, sy, ex: sx, ey: sy, additive: e.shiftKey });
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!view) return;
    const { sx, sy } = pos(e);
    const f = toFont(sx, sy);
    setCursor({ x: Math.round(f.x), y: Math.round(f.y) });
    if (!drag) return;
    switch (drag.kind) {
      case "pan":
        setView({ ...view, ox: drag.ox + sx - drag.sx, oy: drag.oy + sy - drag.sy });
        break;
      case "move": {
        let dx = (sx - drag.sx) / view.scale;
        let dy = (drag.sy - sy) / view.scale;
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        setContours(moveSelection(drag.base, sel, Math.round(dx), Math.round(dy)));
        if (!drag.moved) setDrag({ ...drag, moved: true });
        break;
      }
      case "handle":
        setContours(dragHandle(drag.base, drag.ci, drag.pi, f.x, f.y, e.altKey));
        if (!drag.moved) setDrag({ ...drag, moved: true });
        break;
      case "marquee":
        setDrag({ ...drag, ex: sx, ey: sy });
        break;
      case "width":
        setWidth(Math.max(0, Math.round(f.x)));
        break;
      case "pen":
        if (drag.dragging || Math.hypot(sx - drag.sx, sy - drag.sy) > 3) {
          const r = penDrag(contours, pen, f.x, f.y);
          setContours(r.contours);
          setPen(r.pen);
          if (!drag.dragging) setDrag({ ...drag, dragging: true });
        }
        break;
    }
  };

  const onMouseUp = () => {
    if (!drag || !view) return;
    if ((drag.kind === "move" || drag.kind === "handle") && drag.moved) {
      commit(contours, drag.kind === "move" ? "Move points" : "Move handle");
    } else if (drag.kind === "pen") {
      commit(contours, "Draw");
    } else if (drag.kind === "width" && width !== drag.base) {
      commitWidth(width);
    } else if (drag.kind === "marquee") {
      const [x0, x1] = [Math.min(drag.sx, drag.ex), Math.max(drag.sx, drag.ex)];
      const [y0, y1] = [Math.min(drag.sy, drag.ey), Math.max(drag.sy, drag.ey)];
      const next = new Set(drag.additive ? sel : []);
      contours.forEach((c, ci) =>
        c.points.forEach((p, pi) => {
          const px = view.ox + p.x * view.scale;
          const py = view.oy - p.y * view.scale;
          if (px >= x0 && px <= x1 && py >= y0 && py <= y1) next.add(key(ci, pi));
        }),
      );
      setSel(next);
    }
    setDrag(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool !== "select") return;
    const { sx, sy } = pos(e);
    const hit = hitPoint(sx, sy);
    if (hit && isOn(contours[hit[0]].points[hit[1]])) {
      commit(makeSmooth(contours, hit[0], hit[1]), "Make point smooth");
    } else if (!hit) {
      // Double-click on empty space selects every point.
      setSel(new Set(contours.flatMap((c, ci) => c.points.map((_, pi) => key(ci, pi)))));
    }
  };

  // -- keyboard -----------------------------------------------------------------
  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === " ") {
      setSpaceDown(true);
      e.preventDefault();
      return;
    }
    if (mod && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSel(new Set(contours.flatMap((c, ci) => c.points.map((_, pi) => key(ci, pi)))));
      return;
    }
    if (mod && e.key === "0") {
      e.preventDefault();
      fit();
      return;
    }
    if (mod) return; // leave Ctrl+Z, Ctrl+S, ... to the app shortcuts
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && sel.size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      commit(moveSelection(contours, sel, arrows[e.key][0] * step, arrows[e.key][1] * step), "Nudge points");
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && sel.size) {
      e.preventDefault();
      const next = deleteSelection(contours, sel);
      setSel(new Set());
      setPen(NO_PEN);
      commit(next, "Delete points");
      return;
    }
    if (e.key === "Escape") {
      if (pen.contour >= 0) setPen(NO_PEN);
      else if (sel.size) setSel(new Set());
      else closeGlyph();
      return;
    }
    if (e.key === "v" || e.key === "V") setTool("select");
    if (e.key === "p" || e.key === "P") setTool("pen");
    if (e.key === "=" || e.key === "+") zoomBy(1.25);
    if (e.key === "-") zoomBy(0.8);
  };

  const onKeyUp = (e: React.KeyboardEvent) => {
    if (e.key === " ") setSpaceDown(false);
  };

  // -- drawing ------------------------------------------------------------------
  const otherLayerContours = useMemo(
    () => (data ? Object.entries(data.otherLayers).flatMap(([, cs]) => cs) : []),
    [data],
  );

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.w * dpr) || canvas.height !== Math.round(size.h * dpr)) {
      canvas.width = Math.round(size.w * dpr);
      canvas.height = Math.round(size.h * dpr);
    }
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = {
      canvas: css("--canvas"), ink: css("--ink"), muted: css("--muted"), faint: css("--faint"),
      hair: css("--hair"), rule: css("--rule"), select: css("--select"), fill: css("--glyph-fill"),
      ref: css("--reference"),
    };
    const { scale, ox, oy } = view;
    const X = (x: number) => ox + x * scale;
    const Y = (y: number) => oy - y * scale;
    const tx = (x: number, y: number): [number, number] => [X(x), Y(y)];

    ctx.fillStyle = c.canvas;
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.font = "10.5px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";
    ctx.textBaseline = "bottom";

    // Vertical metrics.
    const metrics: [string, number | null][] = [
      ["Ascender", ascent], ["Cap height", capHeight], ["x-height", xHeight], ["Baseline", 0], ["Descender", -descent],
    ];
    ctx.lineWidth = 1;
    for (const [label, v] of metrics) {
      if (v == null) continue;
      const y = Math.round(Y(v)) + 0.5;
      ctx.strokeStyle = v === 0 ? c.rule : c.hair;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size.w, y);
      ctx.stroke();
      ctx.fillStyle = c.faint;
      ctx.fillText(`${label} ${v}`, 8, y - 2);
    }
    // Advance width.
    for (const x of [0, width]) {
      const sx = Math.round(X(x)) + 0.5;
      ctx.strokeStyle = drag?.kind === "width" && x === width ? c.select : c.rule;
      ctx.beginPath();
      ctx.moveTo(sx, Y(ascent + unitsPerEm * 0.1));
      ctx.lineTo(sx, Y(-descent - unitsPerEm * 0.1));
      ctx.stroke();
    }

    // Other layers (reference) and components.
    if (otherLayerContours.length) {
      ctx.beginPath();
      otherLayerContours.forEach((ct) => traceContour(ctx, ct, tx));
      ctx.strokeStyle = c.ref;
      ctx.stroke();
    }
    if (data?.componentContours.length) {
      ctx.beginPath();
      data.componentContours.forEach((ct) => traceContour(ctx, ct, tx));
      ctx.fillStyle = c.ref;
      ctx.fill("nonzero");
    }

    // The outline.
    ctx.beginPath();
    contours.forEach((ct) => traceContour(ctx, ct, tx));
    ctx.fillStyle = c.fill;
    ctx.fill("nonzero");
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Sidebearings under the descender.
    const b = bounds([...contours, ...(data?.componentContours ?? [])]);
    if (b) {
      ctx.fillStyle = c.muted;
      const y = Y(-descent) + 16;
      ctx.textAlign = "left";
      ctx.fillText(`${Math.round(b[0])}`, X(0) + 4, y);
      ctx.textAlign = "right";
      ctx.fillText(`${Math.round(width - b[2])}`, X(width) - 4, y);
    }
    ctx.textAlign = "center";
    ctx.fillStyle = c.muted;
    ctx.fillText(`${width}`, X(width / 2), Y(-descent) + 16);
    ctx.textAlign = "left";

    // Pen preview.
    const active = contours[pen.contour];
    if (tool === "pen" && active && !active.closed && cursor && !drag) {
      const last = active.points[active.points.length - 1];
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = c.muted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(last.x), Y(last.y));
      if (pen.out) ctx.bezierCurveTo(X(pen.out.x), Y(pen.out.y), X(cursor.x), Y(cursor.y), X(cursor.x), Y(cursor.y));
      else ctx.lineTo(X(cursor.x), Y(cursor.y));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Handles and points.
    ctx.lineWidth = 1;
    contours.forEach((ct, ci) => {
      ct.points.forEach((p, pi) => {
        if (isOn(p)) return;
        const n = ct.points.length;
        for (const d of [-1, 1]) {
          const j = ct.closed ? (pi + d + n) % n : pi + d;
          const q = ct.points[j];
          if (q && isOn(q)) {
            ctx.strokeStyle = c.faint;
            ctx.beginPath();
            ctx.moveTo(X(p.x), Y(p.y));
            ctx.lineTo(X(q.x), Y(q.y));
            ctx.stroke();
          }
        }
      });
      ct.points.forEach((p, pi) => {
        const selected = sel.has(key(ci, pi));
        const x = X(p.x);
        const y = Y(p.y);
        ctx.fillStyle = selected ? c.select : c.canvas;
        ctx.strokeStyle = selected ? c.select : isOn(p) ? c.ink : c.muted;
        ctx.beginPath();
        if (!isOn(p)) ctx.arc(x, y, 2.75, 0, Math.PI * 2);
        else if (p.smooth) ctx.arc(x, y, 3.75, 0, Math.PI * 2);
        else ctx.rect(x - 3.5, y - 3.5, 7, 7);
        ctx.fill();
        ctx.stroke();
        if (pi === 0 && isOn(p)) {
          // Start point: a ring marks where the contour begins.
          ctx.beginPath();
          ctx.arc(x, y, 6.5, 0, Math.PI * 2);
          ctx.strokeStyle = selected ? c.select : c.faint;
          ctx.stroke();
        }
      });
    });

    if (drag?.kind === "marquee") {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = c.select;
      ctx.strokeRect(
        Math.min(drag.sx, drag.ex) + 0.5, Math.min(drag.sy, drag.ey) + 0.5,
        Math.abs(drag.ex - drag.sx), Math.abs(drag.ey - drag.sy),
      );
      ctx.setLineDash([]);
    }
  });

  // -- point fields -------------------------------------------------------------
  const single = sel.size === 1 ? parseKey([...sel][0]) : null;
  const singlePoint = single ? contours[single[0]]?.points[single[1]] : null;
  const setPointCoord = (axis: "x" | "y", value: number) => {
    if (!single || !singlePoint || Number.isNaN(value)) return;
    const d = value - singlePoint[axis];
    if (d === 0) return;
    commit(moveSelection(contours, sel, axis === "x" ? d : 0, axis === "y" ? d : 0), "Move point");
  };

  const copyToBackground = () => {
    const back = layers.find((l) => l.background && l.name !== layer)?.name;
    if (!back) return;
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await engine.setOutline(fontId, glyphName, clone(contours), { layer: back, label: `Copy outline to ${back}` });
        setHistory(fontId, g.history);
        setData((d) => (d ? { ...d, otherLayers: { ...d.otherLayers, [back]: g.contours } } : d));
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

  const cursorStyle = drag?.kind === "pan" ? "grabbing" : spaceDown ? "grab" : tool === "pen" ? "crosshair" : "default";
  const backLayer = layers.find((l) => l.background && l.name !== layer);

  return (
    <section className="editor">
      <div className="editor-bar">
        <button className="back" onClick={closeGlyph} title="Back to the font overview (Esc)">All glyphs</button>
        <span className="glyph-title">{glyphName}</span>
        <span className="sep" />
        <div className="segmented" role="radiogroup" aria-label="Tool">
          <button role="radio" aria-checked={tool === "select"} className={tool === "select" ? "on" : ""} onClick={() => setTool("select")} title="Select and move points (V)">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2l8.5 6.5-4 .6 2.2 4.4-1.6.8-2.2-4.4L3.5 13z" /></svg>
            Select
          </button>
          <button role="radio" aria-checked={tool === "pen"} className={tool === "pen" ? "on" : ""} onClick={() => setTool("pen")} title="Draw contours: click for corners, drag for curves (P)">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l4.5 7-4.5 6-4.5-6z M8 1.5v6.5 M8 9.5a1 1 0 1 0 0 .01" /></svg>
            Pen
          </button>
        </div>
        <span className="sep" />
        <label className="bar-field">
          Layer
          <select value={layer} onChange={(e) => setLayer(e.target.value)}>
            {(layers.length ? layers : [{ name: "Fore", background: false, quadratic: false }]).map((l) => (
              <option key={l.name} value={l.name}>{l.name === "Fore" ? "Foreground" : l.name === "Back" ? "Background" : l.name}</option>
            ))}
          </select>
        </label>
        {backLayer ? (
          <button onClick={copyToBackground} title={`Copy this outline to the ${backLayer.name} layer as a reference`} disabled={!contours.length}>
            Copy to background
          </button>
        ) : null}
        <span className="sep" />
        <NumberField label="Width" value={width} onCommit={commitWidth} />
        {singlePoint ? (
          <>
            <NumberField label="X" value={singlePoint.x} onCommit={(v) => setPointCoord("x", v)} />
            <NumberField label="Y" value={singlePoint.y} onCommit={(v) => setPointCoord("y", v)} />
          </>
        ) : sel.size > 1 ? (
          <span className="bar-note">{sel.size} points</span>
        ) : null}
        <span className="spacer" />
        <span className="bar-note coords">{cursor ? `${cursor.x}, ${cursor.y}` : ""}</span>
        <button onClick={() => zoomBy(0.8)} title="Zoom out (-)" aria-label="Zoom out">−</button>
        <button onClick={fit} title="Fit glyph (Ctrl+0)">Fit</button>
        <button onClick={() => zoomBy(1.25)} title="Zoom in (+)" aria-label="Zoom in">+</button>
      </div>
      <div className="editor-canvas" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          tabIndex={0}
          style={{ cursor: cursorStyle }}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={() => {
            setCursor(null);
            if (drag) onMouseUp();
          }}
          onDoubleClick={onDoubleClick}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={() => setSpaceDown(false)}
          aria-label={`Outline of ${glyphName}`}
        />
        {data && contours.length === 0 && !data.componentContours.length && tool === "select" ? (
          <div className="editor-hint">This glyph is empty. Press P and click to draw; drag to make curves.</div>
        ) : null}
      </div>
    </section>
  );
}

function NumberField({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const done = () => {
    const v = Number(text);
    if (text.trim() !== "" && !Number.isNaN(v) && v !== value) onCommit(v);
    else setText(String(value));
  };
  return (
    <label className="bar-field">
      {label}
      <input
        className="num"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(String(value));
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </label>
  );
}
