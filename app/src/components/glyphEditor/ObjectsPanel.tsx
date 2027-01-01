// The Objects panel (M21.2), as Illustrator's Layers panel: the glyph's groups and shapes, front first. Click to
// select (Shift adds), double-click a name to rename, drag a row to change the stacking order; a group opens to show
// its shapes, and clicking one isolates the group with that shape picked.
import { useState } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, LockOpen } from "lucide-react";
import type { Contour } from "../../engine";
import { listObjects, thumbnail, type GlyphObject } from "../../editor/objects";

export function ObjectsPanel(props: {
  contours: Contour[];
  /** Contours with a picked point. */
  picked: Set<number>;
  isolated: string | null;
  select: (indices: number[], add: boolean) => void;
  pickMember: (group: string, indices: number[]) => void;
  rename: (obj: GlyphObject, text: string) => void;
  move: (moving: number[], before: number[] | null) => void;
  /** Hide or show, lock or unlock these contours (all of them on when any is off). */
  toggle: (indices: number[], flag: "hidden" | "locked") => void;
}) {
  const { contours, picked, isolated, select, pickMember, rename, move, toggle } = props;
  const objects = listObjects(contours);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [dragging, setDragging] = useState<GlyphObject | null>(null);
  // Where a dragged row would land: above the row with this id, or "end" for the bottom (the back).
  const [dropAt, setDropAt] = useState<string | null>(null);

  if (!objects.length) return <p className="dock-hint">No shapes yet. Draw one, and each shape or group you make is listed here, front first.</p>;

  const on = (o: GlyphObject) => o.indices.every((i) => picked.has(i));
  const drop = () => {
    if (dragging && dropAt) {
      const target = dropAt === "end" ? null : objects.find((o) => o.id === dropAt) ?? null;
      if (target !== dragging) move(dragging.indices, target ? target.indices : null);
    }
    setDragging(null);
    setDropAt(null);
  };

  const row = (o: GlyphObject, member: string | null) => {
    const t = thumbnail(o.indices.map((i) => contours[i]));
    const isOpen = open.has(o.id);
    const hidden = o.indices.every((i) => contours[i].hidden);
    const locked = o.indices.every((i) => contours[i].locked);
    const flagButton = (flag: "hidden" | "locked") => {
      const set = flag === "hidden" ? hidden : locked;
      const Icon = flag === "hidden" ? (set ? EyeOff : Eye) : set ? Lock : LockOpen;
      const what = flag === "hidden" ? (set ? "Show" : "Hide") : set ? "Unlock" : "Lock";
      return (
        <button
          className={`obj-flag${set ? " set" : ""}`}
          aria-pressed={set}
          aria-label={`${what} ${o.name}`}
          title={flag === "hidden" ? (set ? "Hidden: click to show (still exported)" : "Hide in the editor (still exported)") : set ? "Locked: click to unlock" : "Lock: seen, but can't be picked or changed"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            toggle(o.indices, flag);
          }}
        >
          <Icon aria-hidden="true" />
        </button>
      );
    };
    return (
      <li key={o.id} className={member ? "member" : undefined}>
        <div
          className={`obj-row${on(o) ? " on" : ""}${dropAt === o.id && !member ? " drop" : ""}${hidden ? " hidden" : ""}`}
          draggable={!member && editing !== o.id}
          onDragStart={(e) => {
            setDragging(o);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", o.name);
          }}
          onDragOver={(e) => {
            if (!dragging || member) return;
            e.preventDefault();
            setDropAt(o.id);
          }}
          onDrop={(e) => {
            e.preventDefault();
            drop();
          }}
          onDragEnd={() => {
            setDragging(null);
            setDropAt(null);
          }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            if (hidden || locked) return; // shown and unlocked first, as in Illustrator
            if (member) pickMember(member, o.indices);
            else select(o.indices, e.shiftKey);
          }}
          title={member ? "Pick this shape inside its group" : "Click to select (Shift adds); drag to change the order; double-click the name to rename"}
        >
          {flagButton("hidden")}
          {flagButton("locked")}
          {o.kind === "group" ? (
            <button
              className="obj-fold"
              aria-label={isOpen ? "Close the group" : "Open the group"}
              onClick={(e) => {
                e.stopPropagation();
                const next = new Set(open);
                if (isOpen) next.delete(o.id);
                else next.add(o.id);
                setOpen(next);
              }}
            >
              {isOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
            </button>
          ) : (
            <span className="obj-fold" />
          )}
          <svg className="obj-thumb" viewBox={t?.viewBox ?? "0 0 1 1"} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            {t ? <path d={t.d} className={o.kind === "path" || o.kind === "stroke" ? "line" : undefined} /> : null}
          </svg>
          {editing === o.id ? (
            <input
              className="obj-name-edit"
              autoFocus
              defaultValue={o.named ? o.name : ""}
              placeholder={o.name}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  rename(o, e.currentTarget.value);
                  setEditing(null);
                } else if (e.key === "Escape") setEditing(null);
              }}
              onBlur={(e) => {
                rename(o, e.currentTarget.value);
                setEditing(null);
              }}
            />
          ) : (
            <span
              className={`obj-name${o.named ? "" : " faint"}`}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditing(o.id);
              }}
            >
              {o.name}
            </span>
          )}
          {o.kind === "group" ? <span className="obj-count">{o.members.length}</span> : null}
          {isolated && o.kind === "group" && o.name === isolated ? <span className="obj-badge">isolated</span> : null}
        </div>
        {o.kind === "group" && isOpen ? <ul className="obj-list">{o.members.map((m) => row(m, o.name))}</ul> : null}
      </li>
    );
  };

  return (
    <ul
      className="obj-list"
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        if (e.target === e.currentTarget) setDropAt("end");
      }}
      onDrop={(e) => {
        e.preventDefault();
        drop();
      }}
    >
      {objects.map((o) => row(o, null))}
      <li className={`obj-end${dropAt === "end" ? " drop" : ""}`} onDragOver={(e) => { if (dragging) { e.preventDefault(); setDropAt("end"); } }} />
    </ul>
  );
}
