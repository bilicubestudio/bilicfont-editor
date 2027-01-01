// The glyph editor's dock panels as plain views: each gets what it shows and the actions it runs, and the editor
// keeps the state. The markup and wording match what the editor drew inline before.
import { AlignHorizontalSpaceAround, AlignVerticalSpaceAround, FlipHorizontal2, FlipVertical2 } from "lucide-react";
import type { Contour, GlyphAnchor, GlyphBackground, GlyphComponent, GlyphData, PathOp, StrokeJoin } from "../../engine";
import type { AlignEdge } from "../../editor/align";
import { readShape, type Shape } from "../../editor/componentTransform";
import { isOn } from "../../editor/geometry";
import type { Box } from "../../editor/transform";
import { PATH_MENU_OPS, PATHFINDER_OPS } from "../../editorBus";
import NumberField from "../NumberField";
import { ALIGN_BUTTONS, PATHFINDER_ICONS } from "./tools";

type Point = Contour["points"][number];
const ICON = { size: 18, strokeWidth: 1.5, "aria-hidden": true } as const;

export function TransformPanel(props: {
  onePoint: { p: Point; handles: number } | null;
  selBox: Box | null;
  setPointField: (field: "x" | "y", v: number) => void;
  setPointSmooth: (smooth: boolean) => void;
  setBoxField: (field: "x" | "y" | "w" | "h", v: number) => void;
  rotateBy: (deg: number) => void;
  flip: (axisDeg: number) => void;
}) {
  const { onePoint, selBox, setPointField, setPointSmooth, setBoxField, rotateBy, flip } = props;
  if (onePoint)
    return (
      <>
        <div className="dock-sub">{isOn(onePoint.p) ? "Point" : "Handle"}</div>
        <div className="transform-grid">
          <NumberField label="X" value={Math.round(onePoint.p.x)} onCommit={(v) => setPointField("x", v)} title="Horizontal position" />
          <NumberField label="Y" value={Math.round(onePoint.p.y)} onCommit={(v) => setPointField("y", v)} title="Vertical position" />
        </div>
        {onePoint.handles ? (
          <div className="segmented point-kind" role="group" aria-label="Point type">
            <button className={onePoint.p.smooth ? "" : "on"} aria-pressed={!onePoint.p.smooth} onClick={() => setPointSmooth(false)} title="Corner: the handles move on their own">
              Corner
            </button>
            <button className={onePoint.p.smooth ? "on" : ""} aria-pressed={!!onePoint.p.smooth} onClick={() => setPointSmooth(true)} title="Smooth: the handles stay in line">
              Smooth
            </button>
          </div>
        ) : null}
      </>
    );
  if (selBox)
    return (
      <>
        <div className="transform-grid">
          <NumberField label="X" value={Math.round(selBox[0])} onCommit={(v) => setBoxField("x", v)} title="Left edge" />
          <NumberField label="Y" value={Math.round(selBox[1])} onCommit={(v) => setBoxField("y", v)} title="Bottom edge" />
          <NumberField label="W" value={Math.round(selBox[2] - selBox[0])} onCommit={(v) => setBoxField("w", v)} title="Width" />
          <NumberField label="H" value={Math.round(selBox[3] - selBox[1])} onCommit={(v) => setBoxField("h", v)} title="Height" />
        </div>
        <div className="path-row transform-row">
          <NumberField label="Rotate" value={0} onCommit={rotateBy} title="Rotate by degrees, counter-clockwise" />
          <button onClick={() => flip(90)} aria-label="Flip horizontal" title="Flip horizontal">
            <FlipHorizontal2 {...ICON} />
          </button>
          <button onClick={() => flip(0)} aria-label="Flip vertical" title="Flip vertical">
            <FlipVertical2 {...ICON} />
          </button>
        </div>
      </>
    );
  return <p className="dock-hint">Select points or shapes to see their position and size.</p>;
}

export function AlignPanel(props: {
  hasSelection: boolean;
  alignCount: number;
  alignTo: (edge: AlignEdge, name: string) => void;
  distribute: (axis: "x" | "y") => void;
}) {
  const { hasSelection, alignCount, alignTo, distribute } = props;
  if (!hasSelection) return <p className="dock-hint">Select shapes or points to align them.</p>;
  return (
    <>
      <div className="path-row">
        {ALIGN_BUTTONS.map(({ edge, name, Icon }) => (
          <button
            key={edge}
            onClick={() => alignTo(edge, name)}
            aria-label={name}
            title={alignCount > 1 ? `${name}, to the selection` : `${name}, to the glyph's width and cap height`}
          >
            <Icon {...ICON} />
          </button>
        ))}
      </div>
      <div className="path-row align-row">
        <button
          onClick={() => distribute("x")}
          disabled={alignCount < 3}
          aria-label="Distribute horizontally"
          title={alignCount < 3 ? "Distribute horizontally: select three or more shapes or points" : "Distribute horizontally: even gaps"}
        >
          <AlignHorizontalSpaceAround {...ICON} />
        </button>
        <button
          onClick={() => distribute("y")}
          disabled={alignCount < 3}
          aria-label="Distribute vertically"
          title={alignCount < 3 ? "Distribute vertically: select three or more shapes or points" : "Distribute vertically: even gaps"}
        >
          <AlignVerticalSpaceAround {...ICON} />
        </button>
      </div>
    </>
  );
}

export function PathfinderPanel({ canPathfind, runPathOp }: { canPathfind: boolean; runPathOp: (op: PathOp) => void }) {
  return (
    <>
      <div className="path-row">
        {PATHFINDER_OPS.map((p) => {
          const Icon = PATHFINDER_ICONS[p.op]!;
          return (
            <button
              key={p.op}
              onClick={() => runPathOp(p.op)}
              disabled={!canPathfind}
              aria-label={p.name}
              title={canPathfind ? `${p.name}: ${p.hint}` : `${p.name}: select two or more closed contours first`}
            >
              <Icon {...ICON} />
            </button>
          );
        })}
      </div>
      {canPathfind ? null : <p className="dock-hint">Select two or more closed shapes.</p>}
    </>
  );
}

export function OffsetPanel(props: {
  hasContours: boolean;
  picked: boolean;
  distance: number;
  setDistance: (v: number) => void;
  join: StrokeJoin;
  setJoin: (j: StrokeJoin) => void;
  runOffset: (stroke: boolean) => void;
}) {
  const { hasContours, picked, distance, setDistance, join, setJoin, runOffset } = props;
  if (!hasContours) return <p className="dock-hint">Draw a shape to offset it.</p>;
  return (
    <>
      <div className="offset-row">
        <NumberField
          label="Distance"
          value={distance}
          onCommit={(v) => setDistance(Math.max(-500, Math.min(500, Math.round(v))))}
          title="Font units. Offset path grows the shapes by it, or shrinks them when negative; Outline stroke uses it as the width"
        />
        <div className="segmented" role="group" aria-label="Corners">
          {(["round", "miter", "bevel"] as const).map((j) => (
            <button key={j} className={join === j ? "on" : ""} onClick={() => setJoin(j)} title={`${j[0].toUpperCase()}${j.slice(1)} corners`}>
              {j === "round" ? "Round" : j === "miter" ? "Miter" : "Bevel"}
            </button>
          ))}
        </div>
      </div>
      <div className="panel-actions">
        <button onClick={() => runOffset(false)} title={picked ? "Selected shapes" : "All shapes of this layer"}>
          Offset path
        </button>
        <button onClick={() => runOffset(true)} title="Turn the paths into filled outlines, Distance wide">
          Outline stroke
        </button>
      </div>
    </>
  );
}

export function CornersPanel(props: {
  hasSelection: boolean;
  /** How many live ink traps are picked: changing Size or Depth then cuts them again at once. */
  traps: number;
  size: number;
  setSize: (v: number) => void;
  depth: number;
  setDepth: (v: number) => void;
  runCorners: (trap: boolean) => void;
}) {
  const { hasSelection, traps, size, setSize, depth, setDepth, runCorners } = props;
  if (!hasSelection) return <p className="dock-hint">Select corner points to round them or cut an ink trap.</p>;
  return (
    <>
      <div className="offset-row">
        <NumberField
          label="Size"
          value={size}
          onCommit={(v) => setSize(Math.max(1, Math.min(500, Math.round(v))))}
          title={traps ? "How far the picked ink traps open along each side, in font units (changes them at once)" : "Font units along each side of the corner: the radius of a rounded corner, the opening of an ink trap"}
        />
        <NumberField
          label="Depth"
          value={depth}
          onCommit={(v) => setDepth(Math.max(1, Math.min(500, Math.round(v))))}
          title={traps ? "How far the picked ink traps cut into the shape, in font units (changes them at once)" : "How far an ink trap cuts into the shape, in font units"}
        />
      </div>
      <div className="panel-actions">
        <button onClick={() => runCorners(false)} title="Round the selected corner points">
          Round corners
        </button>
        <button onClick={() => runCorners(true)} title="Cut a notch into the selected inner corners; picked ink traps are cut again">
          Ink trap
        </button>
      </div>
      {traps ? <p className="dock-hint">{traps === 1 ? "An ink trap is picked" : `${traps} ink traps are picked`}: change Size or Depth to change {traps === 1 ? "it" : "them"}.</p> : null}
    </>
  );
}

export function PathPanel({ hasContours, picked, runPathOp }: { hasContours: boolean; picked: boolean; runPathOp: (op: PathOp) => void }) {
  if (!hasContours) return <p className="dock-hint">Draw a shape to clean up its path.</p>;
  return (
    <div className="path-menu">
      {PATH_MENU_OPS.map((p) => (
        <button key={p.op} onClick={() => runPathOp(p.op)} title={picked ? "Selected contours" : "All contours of this layer"}>
          {p.name}
        </button>
      ))}
    </div>
  );
}

export function ComponentsPanel(props: {
  components: GlyphComponent[];
  selected: number | null;
  select: (i: number) => void;
  place: (i: number, axis: "x" | "y", v: number) => void;
  reshape: (i: number, change: Partial<Shape>) => void;
  flip: (i: number, axis: "x" | "y") => void;
  decompose: (i: number | null) => void;
  remove: (i: number) => void;
  /** Glyphs that can be added as a component. */
  glyphNames: string[];
  newName: string;
  setNewName: (name: string) => void;
  add: () => void;
}) {
  const { components, selected, select, place, reshape, flip, decompose, remove, glyphNames, newName, setNewName, add } = props;
  const cp = selected !== null ? components[selected] : undefined;
  const pct = (v: number) => Math.round(v * 1000) / 10;
  const s = cp ? readShape(cp.transform) : null;
  return (
    <>
      {components.length ? (
        <ul className="comp-list">
          {components.map((c, i) => (
            <li key={i}>
              <button className={selected === i ? "on" : ""} onClick={() => select(i)} title="Select this component">
                {c.glyph}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {selected !== null && cp && s ? (
        <>
          <div className="transform-grid">
            <NumberField label="X" value={Math.round(cp.transform[4])} onCommit={(v) => place(selected, "x", v)} title="Horizontal offset of the component" />
            <NumberField label="Y" value={Math.round(cp.transform[5])} onCommit={(v) => place(selected, "y", v)} title="Vertical offset of the component" />
          </div>
          <div className="transform-grid">
            <NumberField label="W%" value={pct(s.scaleX)} onCommit={(v) => v !== 0 && reshape(selected, { scaleX: v / 100 })} title="Horizontal scale, percent" />
            <NumberField label="H%" value={pct(s.scaleY)} onCommit={(v) => v !== 0 && reshape(selected, { scaleY: v / 100 })} title="Vertical scale, percent; negative when flipped" />
          </div>
          <div className="path-row transform-row">
            <NumberField label="Rotate" value={Math.round(s.rotate * 10) / 10} onCommit={(v) => reshape(selected, { rotate: v })} title="Rotation in degrees, counter-clockwise" />
            <button onClick={() => flip(selected, "x")} aria-label="Flip component horizontally" title="Flip horizontally">
              <FlipHorizontal2 {...ICON} />
            </button>
            <button onClick={() => flip(selected, "y")} aria-label="Flip component vertically" title="Flip vertically">
              <FlipVertical2 {...ICON} />
            </button>
          </div>
          {s.scaleX !== 1 || s.scaleY !== 1 || s.rotate !== 0 ? (
            <div className="path-menu">
              <button onClick={() => reshape(selected, { scaleX: 1, scaleY: 1, rotate: 0 })} title="Back to the original size and angle, in place">
                Reset scale and angle
              </button>
            </div>
          ) : null}
          <div className="path-menu">
            <button onClick={() => decompose(selected)} title="Turn this component into ordinary contours you can edit">Decompose</button>
            <button onClick={() => remove(selected)} title="Remove this component (Delete)">Remove</button>
          </div>
        </>
      ) : components.length ? (
        <div className="path-menu">
          <button onClick={() => decompose(null)} title="Turn every component into ordinary contours">Decompose all</button>
        </div>
      ) : null}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input list="component-glyphs" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Glyph name" aria-label="Glyph to add as a component" />
        <datalist id="component-glyphs">
          {glyphNames.map((n) => <option key={n} value={n} />)}
        </datalist>
        <button type="submit" disabled={!newName.trim()} title="Add the glyph as a component; an accent attaches by anchor">Add</button>
      </form>
    </>
  );
}

export function AnchorsPanel(props: {
  anchors: GlyphAnchor[];
  selected: number | null;
  select: (i: number) => void;
  change: (i: number, a: GlyphAnchor) => void;
  remove: (i: number) => void;
  draft: { name: string; type: string };
  setDraft: (d: { name: string; type: string }) => void;
  add: () => void;
}) {
  const { anchors, selected, select, change, remove, draft, setDraft, add } = props;
  const a = selected !== null ? anchors[selected] : undefined;
  return (
    <>
      {anchors.length ? (
        <ul className="comp-list">
          {anchors.map((x, i) => (
            <li key={i}>
              <button className={selected === i ? "on" : ""} onClick={() => select(i)} title={`${x.type} anchor`}>
                {x.name} <span className="faint">{x.type}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {selected !== null && a ? (
        <>
          <div className="transform-grid">
            <NumberField label="X" value={Math.round(a.x)} onCommit={(v) => change(selected, { ...a, x: Math.round(v) })} title="Horizontal position" />
            <NumberField label="Y" value={Math.round(a.y)} onCommit={(v) => change(selected, { ...a, y: Math.round(v) })} title="Vertical position" />
          </div>
          <div className="path-menu">
            <button onClick={() => remove(selected)} title="Remove this anchor (Delete)">Remove</button>
          </div>
        </>
      ) : null}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name" aria-label="Anchor name" />
        <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })} aria-label="Anchor type" title="Base: on a letter, where accents attach. Mark: on an accent, the point that attaches">
          <option value="base">Base</option>
          <option value="mark">Mark</option>
        </select>
        <button type="submit" disabled={!draft.name.trim()} title="Add an anchor">Add</button>
      </form>
    </>
  );
}

export function BackgroundPanel(props: {
  bg: GlyphData["background"];
  imageLoaded: boolean;
  setBg: (next: GlyphBackground | null) => void;
  trace: () => void;
  place: (keep?: boolean) => void;
}) {
  const { bg, imageLoaded, setBg, trace, place } = props;
  if (!bg)
    return (
      <div className="panel-actions">
        <button onClick={() => place()} title="Place a picture behind the glyph to draw over or trace. The font keeps a link to the file, not the image">
          Place image
        </button>
      </div>
    );
  return (
    <>
      <div className="transform-grid">
        <NumberField label="X" value={Math.round(bg.x)} onCommit={(v) => setBg({ ...bg, x: Math.round(v) })} title="Left edge of the image" />
        <NumberField label="Y" value={Math.round(bg.y)} onCommit={(v) => setBg({ ...bg, y: Math.round(v) })} title="Bottom edge of the image" />
        <NumberField label="H" value={Math.round(bg.height)} onCommit={(v) => v > 0 && setBg({ ...bg, height: Math.round(v) })} title="Height of the image; the width follows" />
        <NumberField label="%" value={Math.round(bg.opacity * 100)} onCommit={(v) => setBg({ ...bg, opacity: Math.max(0.05, Math.min(1, v / 100)) })} title="Opacity of the image" />
      </div>
      <div className="offset-row">
        <NumberField
          label="Threshold"
          value={bg.threshold}
          onCommit={(v) => setBg({ ...bg, threshold: Math.max(1, Math.min(254, Math.round(v))) })}
          title="Pixels darker than this (0 to 255) are traced as ink"
        />
      </div>
      <div className="path-menu">
        <button onClick={trace} disabled={!imageLoaded} title="Trace the dark areas of the image into outlines">Auto-trace</button>
        {!bg.file ? (
          <button onClick={() => place(true)} title={`Not found: ${bg.path}. Pick the image again; its place and size stay`}>
            Find missing image
          </button>
        ) : null}
        <button onClick={() => place()} title="Place another image">Replace image</button>
        <button onClick={() => setBg(null)} title="Remove the image">Remove image</button>
      </div>
    </>
  );
}
