import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { engine, type Contour, type Preview } from "../engine";
import type { OpenDoc } from "../store";
import { clampStripHeight, contoursPathD, STRIP_DEFAULT, STRIP_HEIGHT, stripTextSize, withLiveGlyph } from "../previewStrip";
import TextLine from "./TextLine";

interface Props {
  doc: OpenDoc;
  glyphName: string;
  /** The editor's contours and width right now, drags included. */
  contours: Contour[];
  componentContours: Contour[];
  width: number;
  open: (name: string) => void;
}

/** A line of text under the glyph editor that follows every edit; click a glyph in it to edit that glyph. */
export default function PreviewStrip({ doc, glyphName, contours, componentContours, width, open }: Props) {
  const fontId = doc.summary.id;
  const [text, setText] = useState(() => localStorage.getItem("bilic.stripText") ?? STRIP_DEFAULT);
  const [shown, setShown] = useState(() => localStorage.getItem("bilic.stripShown") !== "0");
  const [preview, setPreview] = useState<Preview | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(() => Number(localStorage.getItem("bilic.stripHeight")) || STRIP_HEIGHT.initial);
  const SIZE = stripTextSize(height);

  // The height the canvas and the strip's text share: the editor less its bar and the strip's own text field.
  const room = () => {
    const strip = root.current;
    const editor = strip?.parentElement;
    if (!strip || !editor) return Infinity;
    const bar = editor.querySelector(":scope > .editor-bar") as HTMLElement | null;
    const field = strip.querySelector(".strip-bar") as HTMLElement | null;
    return editor.clientHeight - (bar?.offsetHeight ?? 0) - (field?.offsetHeight ?? 0) - 1;
  };
  // A smaller window keeps the canvas its room: the strip gives way.
  useEffect(() => {
    if (!shown) return;
    const fit = () => setHeight((h) => clampStripHeight(h, room()));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [shown]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const [y0, h0, space] = [e.clientY, height, room()];
    let h = h0;
    const move = (ev: PointerEvent) => {
      h = clampStripHeight(h0 + (y0 - ev.clientY), space);
      setHeight(h);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      localStorage.setItem("bilic.stripHeight", String(h));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  const resetHeight = () => {
    const h = clampStripHeight(STRIP_HEIGHT.initial, room());
    setHeight(h);
    localStorage.setItem("bilic.stripHeight", String(h));
  };

  useEffect(() => {
    localStorage.setItem("bilic.stripText", text);
    if (!shown) return;
    let live = true;
    const t = setTimeout(() => {
      engine
        .preview(fontId, text.replace(/\n/g, " "))
        .then((p) => live && setPreview(p))
        .catch(() => live && setPreview(null));
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [fontId, text, shown, doc.summary, doc.changes]);

  const toggle = () => {
    localStorage.setItem("bilic.stripShown", shown ? "0" : "1");
    setShown(!shown);
  };

  const d = useMemo(() => contoursPathD([...contours, ...componentContours]), [contours, componentContours]);
  const shownPreview = useMemo(() => (preview ? withLiveGlyph(preview, glyphName, d, width) : null), [preview, glyphName, d, width]);
  const glyphs = shownPreview?.lines[0]?.glyphs ?? [];

  // Keep the glyph being edited in view when the text is wider than the strip.
  useEffect(() => {
    const el = stage.current;
    const i = glyphs.findIndex((g) => g.name === glyphName);
    if (!el || i < 0 || !shownPreview) return;
    const k = SIZE / shownPreview.unitsPerEm;
    const x = glyphs[i].x * k;
    if (x < el.scrollLeft || x + glyphs[i].width * k > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.max(0, x - el.clientWidth / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glyphName, shownPreview?.lines[0]?.glyphs.length]);

  return (
    <div className={shown ? "preview-strip" : "preview-strip folded"} ref={root}>
      {shown ? (
        <div
          className="strip-resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Preview height"
          aria-valuenow={height}
          title="Drag to change the preview's height; double-click for the default"
          onPointerDown={startResize}
          onDoubleClick={resetHeight}
        />
      ) : null}
      <div className="strip-bar">
        <input
          className="strip-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          aria-label="Preview text"
          title="Text to preview under the glyph. Use /name for a glyph by name, for example /a.alt"
        />
        <button className="strip-toggle" onClick={toggle} title={shown ? "Hide the text preview" : "Show the text preview"} aria-label={shown ? "Hide the text preview" : "Show the text preview"}>
          {shown ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>
      {shown ? (
        <div className="strip-stage" ref={stage} style={{ height }}>
          {shownPreview ? (
            <TextLine
              preview={shownPreview}
              line={0}
              size={SIZE}
              current={glyphName}
              onGlyph={(i) => {
                const name = glyphs[i]?.name;
                if (name && name !== glyphName) open(name);
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
