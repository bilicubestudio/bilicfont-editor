// The preview card of a tool in the glyph editor's tool rail: a small looping picture of the tool at work, its name and
// key, and a sentence or two on what it does. The pictures are inline SVG animated with SMIL, drawn in the app's
// colours: outlines in ink, points and handles in selection blue. With reduced motion they hold on the finished frame.
import { Hand, Pencil, PenTool, Scissors, ZoomIn, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { label } from "../../editor/keymap";
import { placePreviewCard, TOOL_PREVIEW_TEXT, type Rect } from "../../editor/toolPreview";
import type { Tool } from "./shared";
import { TOOLS } from "./tools";

/** One loop of every picture, in seconds. */
const LOOP = 3.6;
/** The moment of the loop a still picture shows: every scene has finished its action by then. */
const STILL = 2.7;
const DUR = `${LOOP}s`;
const EASE = ".45 0 .25 1";

type V = string | number;

/** An eased animation of one attribute through `values` at `times` (fractions of the loop). */
function anim(attr: string, values: V[], times: number[], ease = true) {
  return (
    <animate
      attributeName={attr}
      values={values.join(";")}
      keyTimes={times.join(";")}
      dur={DUR}
      repeatCount="indefinite"
      calcMode={ease ? "spline" : "linear"}
      keySplines={ease ? Array(values.length - 1).fill(EASE).join(";") : undefined}
    />
  );
}

/** Shown from `on` to `off` (fractions of the loop), hidden the rest of the time. */
function shown(on: number, off = 0.94) {
  return anim("opacity", [0, 0, 1, 1, 0, 0], [0, on, Math.min(on + 0.03, off), off, Math.min(off + 0.04, 1), 1], false);
}

/** An eased move or other transform of a group. */
function move(values: V[], times: number[], type: "translate" | "rotate" | "scale" = "translate") {
  return (
    <animateTransform
      attributeName="transform"
      type={type}
      values={values.join(";")}
      keyTimes={times.join(";")}
      dur={DUR}
      repeatCount="indefinite"
      calcMode="spline"
      keySplines={Array(values.length - 1).fill(EASE).join(";")}
    />
  );
}

/** Movement along `path`, reaching its end between `from` and `to` (fractions of the loop). */
function along(path: string, from: number, to: number) {
  return (
    <animateMotion
      path={path}
      dur={DUR}
      repeatCount="indefinite"
      keyPoints="0;0;1;1"
      keyTimes={`0;${from};${to};1`}
      calcMode="linear"
    />
  );
}

/** A path drawn out from start to end between `from` and `to`, then gone at `off` (fractions of the loop). */
function drawn(from: number, to: number, off?: number) {
  return (
    <>
      {anim("stroke-dashoffset", [1, 1, 0, 0], [0, from, to, 1], false)}
      {shown(from, off)}
    </>
  );
}

/** An anchor point: filled when selected, hollow otherwise. */
function Pt({ x, y, on = false, children }: { x: number; y: number; on?: boolean; children?: ReactNode }) {
  return (
    <rect x={x - 2.5} y={y - 2.5} width={5} height={5} className={on ? "tp-pt on" : "tp-pt"}>
      {children}
    </rect>
  );
}

/** A handle: its line from the anchor and its round knob. */
function Handle({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  return (
    <>
      <line x1={x1} y1={y1} x2={x2} y2={y2} className="tp-handle" />
      <circle cx={x2} cy={y2} r={2.2} className="tp-knob" />
    </>
  );
}

/** The arrow pointer, its tip at the origin: solid for Selection, hollow for Direct Selection. */
function Arrow({ hollow = false }: { hollow?: boolean }) {
  return <path d="M0 0 L0 13 L3.3 9.9 L5.7 15 L8 14 L5.6 9 L10 9 Z" className={hollow ? "tp-arrow hollow" : "tp-arrow"} />;
}

/** A Lucide icon as a pointer, placed so that its working point (`tip`, in the icon's 24-unit box) is at the origin. */
function IconCursor({ Icon, tip, size = 15 }: { Icon: LucideIcon; tip: [number, number]; size?: number }) {
  const k = size / 24;
  return (
    <g transform={`translate(${-tip[0] * k} ${-tip[1] * k})`} className="tp-icon">
      <Icon size={size} strokeWidth={1.75} absoluteStrokeWidth />
    </g>
  );
}

const PenCursor = ({ mark }: { mark?: "+" | "-" }) => (
  <>
    <IconCursor Icon={PenTool} tip={[2, 2]} />
    {mark ? <path d={mark === "+" ? "M13 13 h6 M16 10 v6" : "M13 13 h6"} className="tp-mark" /> : null}
  </>
);
const Crosshair = () => <path d="M-6 0 H-2 M2 0 H6 M0 -6 V-2 M0 2 V6" className="tp-cross" />;
const Brush = ({ r }: { r: number }) => <circle r={r} className="tp-brush" />;

/** A simple letter shape, an A without its crossbar, in a box from (x, y) of 40 × 46. */
const letterA = (x: number, y: number) =>
  `M${x} ${y + 46} L${x + 20} ${y} L${x + 40} ${y + 46} L${x + 31} ${y + 46} L${x + 20} ${y + 19} L${x + 9} ${y + 46} Z`;
const letterPts = (x: number, y: number): [number, number][] => [
  [x, y + 46], [x + 20, y], [x + 40, y + 46], [x + 31, y + 46], [x + 20, y + 19], [x + 9, y + 46],
];

function Selection() {
  return (
    <>
      <path d={letterA(60, 27)} className="tp-ghost" />
      <g>
        {move(["0 0", "0 0", "50 -6", "50 -6", "0 0"], [0, 0.15, 0.6, 0.88, 1])}
        <path d={letterA(60, 27)} className="tp-glyph" />
        {letterPts(60, 27).map(([x, y], i) => <Pt key={i} x={x} y={y} on />)}
        <g transform="translate(84 52)"><Arrow /></g>
      </g>
    </>
  );
}

function Direct() {
  const a = "M30 80 C50 80 70 32 100 32 C130 32 150 80 170 80";
  const b = "M30 80 C50 80 84 16 114 16 C144 16 150 80 170 80";
  const t = [0, 0.15, 0.6, 0.88, 1];
  return (
    <>
      <path d={a} className="tp-ghost" />
      <path d={a} className="tp-path">{anim("d", [a, a, b, b, a], t)}</path>
      <line className="tp-handle">
        {anim("x1", [70, 70, 84, 84, 70], t)}{anim("y1", [32, 32, 16, 16, 32], t)}
        {anim("x2", [130, 130, 144, 144, 130], t)}{anim("y2", [32, 32, 16, 16, 32], t)}
      </line>
      {[0, 60].map((dx) => (
        <circle key={dx} r={2.2} className="tp-knob">
          {anim("cx", [70 + dx, 70 + dx, 84 + dx, 84 + dx, 70 + dx], t)}{anim("cy", [32, 32, 16, 16, 32], t)}
        </circle>
      ))}
      <Pt x={30} y={80} />
      <Pt x={170} y={80} />
      <g>
        {move(["0 0", "0 0", "14 -16", "14 -16", "0 0"], t)}
        <Pt x={100} y={32} on />
        <g transform="translate(102 34)"><Arrow hollow /></g>
      </g>
    </>
  );
}

function Pen() {
  const flat = "M80 30 C80 30 150 62 150 62";
  const bent = "M80 30 C80 30 128 86 150 62";
  return (
    <>
      <path d="M30 78 L80 30" className="tp-path">{shown(0.3)}</path>
      <path d={flat} className="tp-path">{shown(0.52)}{anim("d", [flat, flat, bent, bent], [0, 0.55, 0.78, 1])}</path>
      <g>
        {shown(0.55)}
        <line className="tp-handle" x1={150} y1={62}>
          {anim("x1", [150, 150, 128, 128], [0, 0.55, 0.78, 1])}{anim("y1", [62, 62, 86, 86], [0, 0.55, 0.78, 1])}
          {anim("x2", [150, 150, 172, 172], [0, 0.55, 0.78, 1])}{anim("y2", [62, 62, 38, 38], [0, 0.55, 0.78, 1])}
        </line>
        {[[150, 128], [150, 172]].map(([s, e], i) => (
          <circle key={i} r={2.2} className="tp-knob">
            {anim("cx", [s, s, e, e], [0, 0.55, 0.78, 1])}{anim("cy", [62, 62, i ? 38 : 86, i ? 38 : 86], [0, 0.55, 0.78, 1])}
          </circle>
        ))}
      </g>
      <Pt x={30} y={78}>{shown(0.1)}</Pt>
      <Pt x={80} y={30}>{shown(0.3)}</Pt>
      <Pt x={150} y={62} on>{shown(0.52)}</Pt>
      <g>
        {move(["30 78", "30 78", "80 30", "80 30", "150 62", "150 62", "172 38", "172 38"], [0, 0.1, 0.27, 0.3, 0.5, 0.55, 0.78, 1])}
        <PenCursor />
      </g>
    </>
  );
}

function AddAnchor() {
  return (
    <>
      <path d="M30 70 C60 20 140 20 170 70" className="tp-path" />
      <Pt x={30} y={70} />
      <Pt x={170} y={70} />
      <g>
        {shown(0.5)}
        <Handle x1={100} y1={32.5} x2={75} y2={32.5} />
        <Handle x1={100} y1={32.5} x2={125} y2={32.5} />
        <Pt x={100} y={32.5} on />
      </g>
      <g>
        {move(["120 82", "120 82", "100 32.5", "100 32.5", "120 82"], [0, 0.12, 0.45, 0.9, 1])}
        <PenCursor mark="+" />
      </g>
    </>
  );
}

function DeleteAnchor() {
  const a = "M30 70 C50 70 85 20 100 20 C115 20 150 70 170 70";
  const b = "M30 70 C50 55 75 47.5 100 47.5 C125 47.5 150 55 170 70";
  const t = [0, 0.48, 0.7, 0.9, 1];
  return (
    <>
      <path d={a} className="tp-path">{anim("d", [a, a, b, b, a], t)}</path>
      <Pt x={30} y={70} />
      <Pt x={170} y={70} />
      <Pt x={100} y={20} on>{anim("opacity", [1, 1, 0, 0, 1], [0, 0.46, 0.48, 0.94, 1], false)}</Pt>
      <g>
        {move(["124 76", "124 76", "100 20", "100 20", "124 76"], [0, 0.12, 0.42, 0.9, 1])}
        <PenCursor mark="-" />
      </g>
    </>
  );
}

function AnchorPoint() {
  const a = "M30 76 C30 76 100 26 100 26 C100 26 170 76 170 76";
  const b = "M30 76 C30 76 60 26 100 26 C140 26 170 76 170 76";
  const t = [0, 0.2, 0.65, 0.9, 1];
  return (
    <>
      <path d={a} className="tp-ghost" />
      <path d={a} className="tp-path">{anim("d", [a, a, b, b, a], t)}</path>
      <line y1={26} y2={26} className="tp-handle">{anim("x1", [100, 100, 60, 60, 100], t)}{anim("x2", [100, 100, 140, 140, 100], t)}</line>
      {[60, 140].map((e) => (
        <circle key={e} cy={26} r={2.2} className="tp-knob">{anim("cx", [100, 100, e, e, 100], t)}</circle>
      ))}
      <Pt x={30} y={76} />
      <Pt x={170} y={76} />
      <Pt x={100} y={26} on />
      <g>
        {move(["100 26", "100 26", "140 26", "140 26", "100 26"], t)}
        <path d="M0 0 L0 13 L3.3 9.9 L5.7 15 L8 14 L5.6 9 L10 9 Z" transform="translate(2 2)" className="tp-arrow hollow" />
        <path d="M12 6 l3 -3 l3 3" className="tp-mark" />
      </g>
    </>
  );
}

const ARC = "M20 70 C60 15 140 15 180 70";
/** Points along ARC at t = 1/8 … 7/8, with the one at the top (t = 1/2) kept by the Point Reduce brush. */
const ARC_PTS: [number, number, number][] = [
  [0.125, 36.72, 51.95], [0.25, 56.25, 39.06], [0.375, 77.66, 31.33], [0.5, 100, 28.75],
  [0.625, 122.34, 31.33], [0.75, 143.75, 39.06], [0.875, 163.28, 51.95],
];

function PointReduce() {
  return (
    <>
      <path d={ARC} className="tp-path" />
      <Pt x={20} y={70} />
      <Pt x={180} y={70} />
      {ARC_PTS.map(([t, x, y]) =>
        t === 0.5 ? (
          <Pt key={t} x={x} y={y} />
        ) : (
          <Pt key={t} x={x} y={y}>{anim("opacity", [1, 1, 0, 0, 1], [0, 0.12 + 0.6 * t, 0.15 + 0.6 * t, 0.94, 1], false)}</Pt>
        ),
      )}
      <g>{along(ARC, 0.12, 0.75)}{shown(0.08, 0.82)}<Brush r={13} /></g>
    </>
  );
}

function Smooth() {
  const a = "M20 64 C40 36 50 72 70 46 C90 20 100 54 120 34 C140 16 160 58 180 40";
  const b = "M20 64 C40 56 50 50 70 46 C90 42 100 38 120 36 C140 34 160 38 180 40";
  const t = [0, 0.14, 0.72, 0.9, 1];
  return (
    <>
      <path d={a} className="tp-ghost" />
      <path d={a} className="tp-path">{anim("d", [a, a, b, b, a], t, false)}</path>
      <g>{move(["20 54", "20 54", "180 38", "180 38", "20 54"], [0, 0.14, 0.72, 0.9, 1])}{shown(0.1, 0.8)}<Brush r={13} /></g>
    </>
  );
}

function PencilScene() {
  const p = "M25 72 C45 30 70 30 80 50 S110 82 125 56 S160 24 175 40";
  return (
    <>
      <path d={p} pathLength={1} strokeDasharray="1 1" className="tp-path">{drawn(0.1, 0.62)}</path>
      {[[25, 72], [80, 50], [125, 56], [175, 40]].map(([x, y]) => <Pt key={x} x={x} y={y}>{shown(0.66)}</Pt>)}
      <g>{along(p, 0.1, 0.62)}<IconCursor Icon={Pencil} tip={[2, 22]} /></g>
    </>
  );
}

function BrushScene() {
  const p = "M32 66 C60 22 90 82 120 46 S164 30 172 58";
  return (
    <>
      <path d={p} pathLength={1} strokeDasharray="1 1" className="tp-paint">{drawn(0.1, 0.64)}</path>
      <g>{along(p, 0.1, 0.64)}<Brush r={7} /></g>
    </>
  );
}

function Width() {
  const a = "M25 46 C70 46 130 46 175 46 L175 54 C130 54 70 54 25 54 Z";
  const b = "M25 46 C70 30 130 30 175 46 L175 54 C130 70 70 70 25 54 Z";
  const t = [0, 0.18, 0.62, 0.9, 1];
  return (
    <>
      <path d={a} className="tp-glyph">{anim("d", [a, a, b, b, a], t)}</path>
      <line x1={25} y1={50} x2={175} y2={50} className="tp-ghost" />
      <line x1={100} x2={100} className="tp-handle">{anim("y1", [46, 46, 34, 34, 46], t)}{anim("y2", [54, 54, 66, 66, 54], t)}</line>
      <circle cx={100} r={2.6} className="tp-knob on">{anim("cy", [46, 46, 34, 34, 46], t)}</circle>
      <circle cx={100} r={2.6} className="tp-knob on">{anim("cy", [54, 54, 66, 66, 54], t)}</circle>
      <Pt x={100} y={50} />
      <g>{move(["101 47", "101 47", "101 35", "101 35", "101 47"], t)}<Arrow hollow /></g>
    </>
  );
}

/**
 * Two overlapping circles, their three regions shown: the drag lights each region as the pointer crosses it (left,
 * the overlap, right), and on release the lines between them go, leaving one joined outline.
 */
function ShapeBuilder() {
  const top = "100 27.64";
  const bottom = "100 72.36";
  const regions = [
    { d: `M${top} A30 30 0 1 0 ${bottom} A30 30 0 0 1 ${top} Z`, at: 0.15 },
    { d: `M${top} A30 30 0 0 1 ${bottom} A30 30 0 0 1 ${top} Z`, at: 0.3 },
    { d: `M${top} A30 30 0 1 1 ${bottom} A30 30 0 0 0 ${top} Z`, at: 0.43 },
  ];
  const union = `M${top} A30 30 0 1 0 ${bottom} A30 30 0 1 0 ${top} Z`;
  const drag = "M60 53 C85 47 115 55 140 47";
  const release = 0.62;
  return (
    <>
      <g>
        {anim("opacity", [1, 1, 0, 0, 1], [0, release, release + 0.02, 0.96, 1], false)}
        <circle cx={80} cy={50} r={30} className="tp-glyph" />
        <circle cx={120} cy={50} r={30} className="tp-glyph" />
      </g>
      <path d={union} className="tp-glyph">{shown(release)}</path>
      {regions.map((r) => (
        <path key={r.at} d={r.d} className="tp-pick">
          {anim("opacity", [0, 0, 1, 1, 0, 0], [0, r.at, r.at + 0.04, release, release + 0.12, 1], false)}
        </path>
      ))}
      <path d={drag} pathLength={1} strokeDasharray="1 1" className="tp-drag">{drawn(0.14, 0.56, release)}</path>
      <g>
        {along(drag, 0.14, 0.56)}
        {shown(0.06, 0.9)}
        <Arrow />
        <path d="M11 14 h6 M14 11 v6" className="tp-mark" />
      </g>
    </>
  );
}

function Rectangle() {
  const t = [0, 0.15, 0.62, 0.92, 1];
  return (
    <>
      <rect x={60} y={24} className="tp-glyph">{anim("width", [0, 0, 80, 80, 80], t)}{anim("height", [0, 0, 52, 52, 52], t)}{shown(0.15)}</rect>
      {[[60, 24], [140, 24], [140, 76], [60, 76]].map(([x, y]) => <Pt key={`${x}${y}`} x={x} y={y} on>{shown(0.64)}</Pt>)}
      <g>{move(["60 24", "60 24", "140 76", "140 76", "60 24"], t)}<Crosshair /></g>
    </>
  );
}

function Ellipse() {
  const t = [0, 0.15, 0.62, 0.92, 1];
  return (
    <>
      <ellipse className="tp-glyph">
        {anim("cx", [60, 60, 100, 100, 100], t)}{anim("cy", [24, 24, 50, 50, 50], t)}
        {anim("rx", [0, 0, 40, 40, 40], t)}{anim("ry", [0, 0, 26, 26, 26], t)}{shown(0.15)}
      </ellipse>
      {[[100, 24], [140, 50], [100, 76], [60, 50]].map(([x, y]) => <Pt key={`${x}${y}`} x={x} y={y} on>{shown(0.64)}</Pt>)}
      <g>{move(["60 24", "60 24", "140 76", "140 76", "60 24"], t)}<Crosshair /></g>
    </>
  );
}

function Knife({ id }: { id: string }) {
  const cut = "M72 6 C90 40 104 56 132 96";
  const t = [0, 0.62, 0.76, 0.92, 1];
  return (
    <>
      <defs>
        <clipPath id={`${id}-l`}><path d={`${cut} L0 100 L0 0 Z`} /></clipPath>
        <clipPath id={`${id}-r`}><path d={`${cut} L200 100 L200 0 Z`} /></clipPath>
      </defs>
      <g>
        {move(["0 0", "0 0", "-6 3", "-6 3", "0 0"], t)}
        <g clipPath={`url(#${id}-l)`}><circle cx={100} cy={50} r={32} className="tp-glyph" /></g>
      </g>
      <g>
        {move(["0 0", "0 0", "6 -3", "6 -3", "0 0"], t)}
        <g clipPath={`url(#${id}-r)`}><circle cx={100} cy={50} r={32} className="tp-glyph" /></g>
      </g>
      <path d={cut} pathLength={1} strokeDasharray="1 1" className="tp-drag">{anim("stroke-dashoffset", [1, 1, 0, 0], [0, 0.14, 0.58, 1], false)}{shown(0.14, 0.66)}</path>
      <g>{along(cut, 0.14, 0.58)}{shown(0.08, 0.66)}<Crosshair /></g>
    </>
  );
}

function ScissorsScene() {
  return (
    <>
      <circle cx={100} cy={50} r={30} className="tp-path">{anim("opacity", [1, 1, 0, 0, 1], [0, 0.5, 0.5, 0.94, 1], false)}</circle>
      <path d="M104.18 20.29 A30 30 0 1 1 95.82 20.29" className="tp-path">{shown(0.5)}</path>
      <Pt x={130} y={50} />
      <Pt x={70} y={50} />
      <Pt x={100} y={80} />
      <Pt x={104.18} y={20.29} on>{shown(0.5)}</Pt>
      <Pt x={95.82} y={20.29} on>{shown(0.5)}</Pt>
      <g>
        {move(["150 14", "150 14", "100 20", "100 20", "128 8", "128 8", "150 14"], [0, 0.12, 0.42, 0.5, 0.62, 0.9, 1])}
        <IconCursor Icon={Scissors} tip={[12, 12]} size={14} />
      </g>
    </>
  );
}

function Eraser({ id }: { id: string }) {
  const p = "M74 12 C92 40 108 58 128 90";
  return (
    <>
      <defs>
        <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x={0} y={0} width={200} height={100}>
          <rect width={200} height={100} fill="#fff" />
          <path d={p} pathLength={1} strokeDasharray="1 1" stroke="#000" strokeWidth={14} strokeLinecap="round" fill="none">
            {drawn(0.12, 0.64)}
          </path>
        </mask>
      </defs>
      <rect x={52} y={28} width={96} height={44} rx={6} className="tp-solid" mask={`url(#${id}-m)`} />
      <g>{along(p, 0.12, 0.64)}{shown(0.06, 0.8)}<Brush r={7} /></g>
    </>
  );
}

/** The letter A in a box from (70, 22), its bounding box, and transforms about a point. */
const BOX = { x: 70, y: 22, w: 40, h: 46 };

function FreeTransform() {
  const k = 1.4;
  const t = [0, 0.15, 0.62, 0.9, 1];
  const { x, y, w, h } = BOX;
  const [W, H] = [w * k, h * k];
  return (
    <>
      <path d={letterA(x, y)} className="tp-ghost" />
      <g transform={`translate(${x} ${y})`}>
        <g>
          {move(["1 1", "1 1", `${k} ${k}`, `${k} ${k}`, "1 1"], t, "scale")}
          <path d={letterA(0, 0)} className="tp-glyph" vectorEffect="non-scaling-stroke" />
        </g>
      </g>
      <rect x={x} y={y} className="tp-box">{anim("width", [w, w, W, W, w], t)}{anim("height", [h, h, H, H, h], t)}</rect>
      <rect x={x - 2.5} y={y - 2.5} width={5} height={5} className="tp-pt" />
      <rect y={y - 2.5} width={5} height={5} className="tp-pt">{anim("x", [x + w - 2.5, x + w - 2.5, x + W - 2.5, x + W - 2.5, x + w - 2.5], t)}</rect>
      <rect x={x - 2.5} width={5} height={5} className="tp-pt">{anim("y", [y + h - 2.5, y + h - 2.5, y + H - 2.5, y + H - 2.5, y + h - 2.5], t)}</rect>
      <g>
        {move([`${x + w} ${y + h}`, `${x + w} ${y + h}`, `${x + W} ${y + H}`, `${x + W} ${y + H}`, `${x + w} ${y + h}`], t)}
        <rect x={-2.5} y={-2.5} width={5} height={5} className="tp-pt on" />
        <g transform="translate(3 3)"><Arrow /></g>
      </g>
    </>
  );
}

/** A reference point marker: a small circle with a cross through it. */
const RefPoint = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`} className="tp-ref">
    <circle r={4} />
    <path d="M-7 0 H7 M0 -7 V7" />
  </g>
);

function Rotate() {
  const [cx, cy] = [90, 68];
  const t = [0, 0.15, 0.62, 0.9, 1];
  return (
    <>
      <path d={letterA(BOX.x, BOX.y)} className="tp-ghost" />
      <g>
        {move([`0 ${cx} ${cy}`, `0 ${cx} ${cy}`, `-28 ${cx} ${cy}`, `-28 ${cx} ${cy}`, `0 ${cx} ${cy}`], t, "rotate")}
        <path d={letterA(BOX.x, BOX.y)} className="tp-glyph" />
        <g transform="translate(118 24)"><Arrow /></g>
      </g>
      <RefPoint x={cx} y={cy} />
    </>
  );
}

function Reflect() {
  const sail = "M62 78 L62 22 C78 36 92 58 98 78 Z";
  const ax = 112;
  const t = [0, 0.15, 0.62, 0.9, 1];
  return (
    <>
      <line x1={ax} y1={8} x2={ax} y2={92} className="tp-axis" />
      <path d={sail} className="tp-ghost" />
      <g transform={`translate(${ax} 0)`}>
        <g>
          {move(["1 1", "1 1", "-1 1", "-1 1", "1 1"], t, "scale")}
          <g transform={`translate(${-ax} 0)`}><path d={sail} className="tp-glyph" /></g>
        </g>
      </g>
      <RefPoint x={ax} y={50} />
      <g>{move(["98 30", "98 30", "128 30", "128 30", "98 30"], t)}<Arrow /></g>
    </>
  );
}

function Scale() {
  const [rx, ry] = [BOX.x, BOX.y + BOX.h];
  const k = 1.35;
  const t = [0, 0.15, 0.62, 0.9, 1];
  return (
    <>
      <path d={letterA(BOX.x, BOX.y)} className="tp-ghost" />
      <g transform={`translate(${rx} ${ry})`}>
        <g>
          {move(["1 1", "1 1", `${k} ${k}`, `${k} ${k}`, "1 1"], t, "scale")}
          <g transform={`translate(${-rx} ${-ry})`}><path d={letterA(BOX.x, BOX.y)} className="tp-glyph" vectorEffect="non-scaling-stroke" /></g>
        </g>
      </g>
      <RefPoint x={rx} y={ry} />
      <g>
        {move(["112 22", "112 22", `${rx + 42 * k} ${ry - 46 * k}`, `${rx + 42 * k} ${ry - 46 * k}`, "112 22"], t)}
        <Arrow />
      </g>
    </>
  );
}

function Measure() {
  const crossings = [60, 76, 124, 140];
  return (
    <>
      <rect x={60} y={22} width={16} height={58} className="tp-solid" />
      <rect x={124} y={22} width={16} height={58} className="tp-solid" />
      <line x1={36} y1={51} x2={164} y2={51} pathLength={1} strokeDasharray="1 1" className="tp-measure">{drawn(0.12, 0.6)}</line>
      {crossings.map((x) => (
        <line key={x} x1={x} y1={46} x2={x} y2={56} className="tp-measure">{shown(0.12 + (0.48 * (x - 36)) / 128)}</line>
      ))}
      <g>
        {shown(0.6)}
        <text x={68} y={17} className="tp-read">16</text>
        <text x={132} y={17} className="tp-read">16</text>
        <text x={100} y={94} className="tp-read">128 · 0°</text>
      </g>
      <g>{move(["36 51", "36 51", "164 51", "164 51", "36 51"], [0, 0.12, 0.6, 0.92, 1])}<Crosshair /></g>
    </>
  );
}

const GRID = (
  <g className="tp-grid">
    {[-40, -20, 0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240].map((x) => <line key={`v${x}`} x1={x} y1={-40} x2={x} y2={140} />)}
    {[-40, -20, 0, 20, 40, 60, 80, 100, 120, 140].map((y) => <line key={`h${y}`} x1={-40} y1={y} x2={240} y2={y} />)}
  </g>
);

function HandScene() {
  const t = [0, 0.15, 0.62, 0.9, 1];
  return (
    <>
      <g>
        {move(["0 0", "0 0", "40 -14", "40 -14", "0 0"], t)}
        {GRID}
        <path d={letterA(BOX.x - 10, BOX.y + 4)} className="tp-glyph" />
      </g>
      <g>{move(["86 52", "86 52", "126 38", "126 38", "86 52"], t)}<IconCursor Icon={Hand} tip={[12, 12]} size={16} /></g>
    </>
  );
}

function ZoomScene() {
  const [cx, cy] = [100, 50];
  const t = [0, 0.3, 0.6, 0.9, 1];
  return (
    <>
      <g transform={`translate(${cx} ${cy})`}>
        <g>
          {move(["1 1", "1 1", "1.6 1.6", "1.6 1.6", "1 1"], t, "scale")}
          <g transform={`translate(${-cx} ${-cy})`}>
            {GRID}
            <path d={letterA(80, 27)} className="tp-glyph" vectorEffect="non-scaling-stroke" />
          </g>
        </g>
      </g>
      <g>{move(["120 74", "120 74", "100 50", "100 50", "120 74"], [0, 0.1, 0.28, 0.9, 1])}<IconCursor Icon={ZoomIn} tip={[11, 11]} size={16} /></g>
    </>
  );
}

const SCENES: Record<Tool, (p: { id: string }) => ReactNode> = {
  selection: Selection,
  direct: Direct,
  pen: Pen,
  addAnchor: AddAnchor,
  deleteAnchor: DeleteAnchor,
  anchorPoint: AnchorPoint,
  pointReduce: PointReduce,
  smooth: Smooth,
  pencil: PencilScene,
  brush: BrushScene,
  width: Width,
  shapeBuilder: ShapeBuilder,
  rectangle: Rectangle,
  ellipse: Ellipse,
  knife: Knife,
  scissors: ScissorsScene,
  eraser: Eraser,
  freeTransform: FreeTransform,
  rotate: Rotate,
  reflect: Reflect,
  scale: Scale,
  measure: Measure,
  hand: HandScene,
  zoom: ZoomScene,
};

/** The card for `tool`, beside `anchor` (the tool's button, or the flyout row it is in). */
export function ToolPreview({ tool, anchor }: { tool: Tool; anchor: Rect }) {
  const card = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const view = { width: window.innerWidth, height: window.innerHeight };
  const [at, setAt] = useState(() => placePreviewCard(anchor, undefined, view));
  const t = TOOLS.find((x) => x.id === tool)!;
  const key = label(`tool.${tool}`);
  const Scene = SCENES[tool];

  // Placed again at its real size, which the text decides.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    setAt(placePreviewCard(anchor, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, anchor.left, anchor.top, anchor.right, anchor.bottom]);

  // With reduced motion the picture holds still on its finished frame.
  useLayoutEffect(() => {
    const s = svg.current;
    if (!s || !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    s.pauseAnimations();
    s.setCurrentTime(STILL);
  }, [tool]);

  return (
    <div className="tool-preview" ref={card} role="tooltip" id="tool-preview" style={{ left: at.x, top: at.y }}>
      <svg ref={svg} className="tool-preview-art" viewBox="0 0 200 100" aria-hidden="true" key={tool}>
        <Scene id={`tp-${tool}`} />
      </svg>
      <div className="tool-preview-text">
        <div className="tool-preview-head">
          <span className="tool-preview-name">{t.name}</span>
          {key ? <kbd>{key}</kbd> : null}
        </div>
        <p>{TOOL_PREVIEW_TEXT[tool]}</p>
      </div>
    </div>
  );
}
