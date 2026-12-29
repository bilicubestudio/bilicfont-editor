// Typed client for the engine sidecar, through the Rust bridge.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface FontSummary {
  id: string;
  dirty: boolean;
  sourcePath: string | null;
  savePath: string | null;
  schemaVersion: number;
  path: string | null;
  fontName: string;
  familyName: string;
  fullName: string;
  weight: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  italicAngle: number;
  xHeight: number | null;
  capHeight: number | null;
  isQuadratic: boolean;
  glyphCount: number;
  glyphOrder: string[];
}

export interface GlyphCell {
  name: string;
  unicode: number | null;
  width: number;
  hasComponents: boolean;
  svgPath?: string;
}

export interface GlyphGrid {
  fontId: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  glyphs: GlyphCell[];
}

export interface OutlinePoint {
  x: number;
  y: number;
  /** On-curve points only; off-curve (handle) points have no type. */
  type?: "move" | "line" | "curve" | "qcurve";
  smooth?: boolean;
}

export interface Contour {
  closed: boolean;
  points: OutlinePoint[];
}

export interface History {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

export interface GlyphData {
  name: string;
  unicode: number | null;
  width: number;
  leftSideBearing: number | null;
  rightSideBearing: number | null;
  bbox: [number, number, number, number] | null;
  layer: string;
  contours: Contour[];
  otherLayers: Record<string, Contour[]>;
  componentContours: Contour[];
  components: { glyph: string; transform: number[] }[];
  anchors: { name: string; type: string; x: number; y: number }[];
  history: History;
}

export interface LayerInfo {
  name: string;
  background: boolean;
  quadratic: boolean;
}

export interface HistoryStep {
  label: string;
  glyphs: string[];
  history: History;
}

export interface EngineInfo {
  engineVersion: string;
  fontforgeVersion: string;
  commands: string[];
}

export type EngineEvent =
  | { type: "engine.ready" }
  | { type: "font.opened"; fontId: string }
  | { type: "font.changed"; fontId: string; dirty: boolean; fields?: string[]; glyphs?: string[] }
  | { type: "font.saved"; fontId: string; path: string }
  | { type: "font.exported"; fontId: string; path: string }
  | { type: "font.closed"; fontId: string };

export class EngineError extends Error {
  constructor(public code: string, message: string, public data: unknown = null) {
    super(message);
  }
}

async function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  try {
    return await invoke<T>("engine_call", { method, params });
  } catch (err) {
    const e = err as { code?: string; message?: string; data?: unknown } | string;
    if (typeof e === "string") throw new EngineError("bridge_error", e);
    throw new EngineError(e.code ?? "unknown", e.message ?? String(err), e.data ?? null);
  }
}

export const engine = {
  info: () => call<EngineInfo>("engine.info"),
  newFont: (familyName?: string) => call<FontSummary>("font.new", { familyName }),
  open: (path: string) => call<FontSummary>("font.open", { path }),
  fontInfo: (fontId: string) => call<FontSummary>("font.info", { fontId }),
  glyphs: (fontId: string, names?: string[]) => call<GlyphGrid>("font.glyphs", { fontId, names }),
  layers: (fontId: string) => call<LayerInfo[]>("font.layers", { fontId }),
  glyph: (fontId: string, name: string, layer?: string) => call<GlyphData>("glyph.get", { fontId, name, layer }),
  setOutline: (fontId: string, name: string, contours: Contour[], opts: { layer?: string; width?: number; label?: string } = {}) =>
    call<GlyphData>("glyph.setOutline", { fontId, name, contours, ...opts }),
  setWidth: (fontId: string, name: string, width: number) => call<GlyphData>("glyph.setWidth", { fontId, name, width }),
  addGlyphs: (fontId: string, unicodes: number[]) =>
    call<{ added: string[]; history: History }>("font.addGlyphs", { fontId, unicodes }),
  history: (fontId: string) => call<History>("font.history", { fontId }),
  undo: (fontId: string) => call<HistoryStep>("font.undo", { fontId }),
  redo: (fontId: string) => call<HistoryStep>("font.redo", { fontId }),
  setInfo: (fontId: string, fields: { familyName?: string; fontName?: string; fullName?: string; weight?: string }) =>
    call<FontSummary>("font.setInfo", { fontId, ...fields }),
  save: (fontId: string, path?: string) => call<FontSummary>("font.save", { fontId, path }),
  exportFont: (fontId: string, path: string) =>
    call<{ fontId: string; path: string; format: string }>("font.export", { fontId, path }),
  close: (fontId: string, force = false) => call<{ fontId: string; closed: boolean }>("font.close", { fontId, force }),
  restart: () => invoke<void>("engine_restart"),
  startupPaths: () => invoke<string[]>("startup_paths"),
};

export function onEngineEvent(handler: (e: EngineEvent) => void): Promise<UnlistenFn> {
  return listen<EngineEvent>("engine://event", (msg) => handler(msg.payload));
}

export function onEngineExited(handler: () => void): Promise<UnlistenFn> {
  return listen("engine://exited", () => handler());
}
