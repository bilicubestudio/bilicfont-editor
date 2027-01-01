// The glyph editor's tool rail. In one column every tool has its own button. In two columns related tools share one
// slot that shows the last one used; a small corner mark says there are more. Press and hold a slot (or right-click it,
// or press the right arrow key) to open a flyout with all of them and their keys.
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { label } from "../../editor/keymap";
import { PREVIEW_DELAY_MS, PREVIEW_GRACE_MS, type Rect } from "../../editor/toolPreview";
import { useEditorBus } from "../../editorBus";
import type { Tool } from "./shared";
import { ToolPreview } from "./ToolPreview";
import { TOOL_SLOTS, TOOLS } from "./tools";

const HOLD_MS = 350;
const STORE = "bilic.toolSlots";
const def = (id: Tool) => TOOLS.find((t) => t.id === id)!;
const keyOf = (id: Tool) => label(`tool.${id}`);
const titleOf = (id: Tool) => {
  const t = def(id);
  const key = keyOf(id);
  return `${t.name}${key ? ` (${key})` : ""}: ${t.hint}`;
};

function loadShown(): Record<string, Tool> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Record<string, Tool>;
    const out: Record<string, Tool> = {};
    for (const s of TOOL_SLOTS) out[s.id] = s.tools.includes(saved[s.id]) ? saved[s.id] : s.tools[0];
    return out;
  } catch {
    return Object.fromEntries(TOOL_SLOTS.map((s) => [s.id, s.tools[0]]));
  }
}

export function ToolRail(props: {
  tool: Tool;
  chooseTool: (t: Tool) => void;
  /** Hand the keyboard back to the canvas after a pick. */
  done: () => void;
  two: boolean;
  toggleTwo: () => void;
  /** Two columns because one does not fit the height (the toggle can't go back to one then). */
  forced?: boolean;
  /** Called when one column stops fitting the rail's height, or fits again. */
  onFit?: (needsTwo: boolean) => void;
}) {
  const { tool, chooseTool, done, two, toggleTwo, forced, onFit } = props;
  // One column that runs past the bottom switches to two; the height one column needs is kept to switch back.
  const nav = useRef<HTMLElement>(null);
  const oneHeight = useRef(0);
  useEffect(() => {
    const el = nav.current;
    if (!el || !onFit) return;
    const check = () => {
      if (!two) {
        oneHeight.current = el.scrollHeight;
        if (el.scrollHeight > el.clientHeight + 1) onFit(true);
      } else if (forced && oneHeight.current && el.clientHeight >= oneHeight.current) onFit(false);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [two, forced, onFit]);
  const [shown, setShown] = useState(loadShown);
  const [open, setOpen] = useState<{ slot: string; x: number; y: number } | null>(null);
  const hold = useRef<number | null>(null);
  const flyout = useRef<HTMLDivElement>(null);
  const previews = useEditorBus((s) => s.toolPreviews);
  const [preview, setPreview] = useState<{ tool: Tool; anchor: Rect } | null>(null);
  const previewTimer = useRef<number | null>(null);
  /** When the last card closed, so the next tool's card can open at once while the pointer runs down the rail. */
  const previewClosed = useRef(0);
  /** Set by a press on a tool: no card until the pointer leaves it. */
  const previewPressed = useRef(false);

  const cancelPreview = () => {
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    previewTimer.current = null;
  };
  const hidePreview = () => {
    cancelPreview();
    setPreview((p) => {
      if (p) previewClosed.current = performance.now();
      return null;
    });
  };
  /** The card for `id` after the hover delay, beside `el`; for a flyout row, beside the whole flyout. */
  const previewOn = (id: Tool, el: HTMLElement, beside?: HTMLElement | null) => {
    cancelPreview();
    if (!previews || previewPressed.current) return;
    const r = el.getBoundingClientRect();
    const b = beside?.getBoundingClientRect();
    const anchor = { left: b?.left ?? r.left, right: b?.right ?? r.right, top: r.top, bottom: r.bottom };
    const soon = preview !== null || performance.now() - previewClosed.current < PREVIEW_GRACE_MS;
    previewTimer.current = window.setTimeout(() => {
      previewTimer.current = null;
      setPreview({ tool: id, anchor });
    }, soon ? 0 : PREVIEW_DELAY_MS);
  };
  const previewOff = () => {
    previewPressed.current = false;
    hidePreview();
  };
  const previewPress = () => {
    previewPressed.current = true;
    hidePreview();
  };

  useEffect(() => cancelPreview, []);
  useEffect(() => {
    if (!previews) hidePreview();
  }, [previews]);
  // The card goes when the canvas is scrolled or zoomed, a key is pressed or the window loses focus.
  useEffect(() => {
    if (!preview) return;
    const off = () => hidePreview();
    window.addEventListener("wheel", off, true);
    window.addEventListener("keydown", off, true);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("wheel", off, true);
      window.removeEventListener("keydown", off, true);
      window.removeEventListener("blur", off);
    };
  }, [preview]);

  // A tool picked any way (its key, a menu) becomes the one its slot shows.
  useEffect(() => {
    const slot = TOOL_SLOTS.find((s) => s.tools.includes(tool));
    if (!slot || shown[slot.id] === tool) return;
    const next = { ...shown, [slot.id]: tool };
    setShown(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  }, [tool, shown]);

  // The flyout closes on a press outside it or on Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!flyout.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        done();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    flyout.current?.querySelector<HTMLButtonElement>("button[aria-checked=true], button")?.focus();
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, done]);

  useEffect(() => setOpen(null), [two]);

  const openAt = (slot: string, el: HTMLElement) => {
    hidePreview();
    const r = el.getBoundingClientRect();
    setOpen({ slot, x: r.right + 2, y: r.top });
  };
  const stopHold = () => {
    if (hold.current !== null) window.clearTimeout(hold.current);
    hold.current = null;
  };
  const pick = (t: Tool) => {
    setOpen(null);
    chooseTool(t);
    done();
  };

  // One column lists every tool on its own, in slot order; two columns group them.
  const slots = two ? TOOL_SLOTS : TOOL_SLOTS.flatMap((s) => s.tools.map((t) => ({ id: t as string, group: s.group, tools: [t] })));
  const openSlot = open ? slots.find((s) => s.id === open.slot) : undefined;
  return (
    <>
    <nav ref={nav} className="tool-rail" role="radiogroup" aria-label="Tools" aria-orientation="vertical">
      <button
        className="rail-toggle"
        disabled={forced}
        onClick={() => {
          toggleTwo();
          done();
        }}
        title={forced ? "Two columns: the window is too short for one" : two ? "Show the tools in one column" : "Show the tools in two columns"}
        aria-label={two ? "Tools in one column" : "Tools in two columns"}
      >
        {two ? <ChevronsLeft size={14} strokeWidth={1.5} aria-hidden="true" /> : <ChevronsRight size={14} strokeWidth={1.5} aria-hidden="true" />}
      </button>
      {slots.map((s, i) => {
        const id = s.tools.length > 1 ? (shown[s.id] ?? s.tools[0]) : s.tools[0];
        const t = def(id);
        const more = s.tools.length > 1;
        const on = s.tools.includes(tool);
        return (
          <Fragment key={s.id}>
            {/* Two columns run the slots on two to a row, with no separators to leave gaps. */}
            {!two && i > 0 && slots[i - 1].group !== s.group ? <span className="rail-sep" aria-hidden="true" /> : null}
            <button
              role="radio"
              aria-checked={on}
              aria-haspopup={more ? "menu" : undefined}
              aria-expanded={more ? open?.slot === s.id : undefined}
              aria-label={`${t.name}${keyOf(id) ? ` (${keyOf(id)})` : ""}${more ? ", hold for related tools" : ""}`}
              className={[on ? "on" : "", more ? "more" : "", open?.slot === s.id ? "open" : ""].join(" ").trim()}
              // The preview card says it better than a tooltip, so the tooltip is only there with the cards off.
              title={previews ? undefined : more ? `${titleOf(id)}\nHold or right-click for: ${s.tools.map((x) => def(x).name).join(", ")}` : titleOf(id)}
              aria-describedby={preview?.tool === id ? "tool-preview" : undefined}
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch" && e.buttons === 0 && !open) previewOn(id, e.currentTarget);
              }}
              onPointerDown={(e) => {
                previewPress();
                if (e.button !== 0 || !more) return;
                const el = e.currentTarget;
                stopHold();
                hold.current = window.setTimeout(() => {
                  hold.current = null;
                  openAt(s.id, el);
                }, HOLD_MS);
              }}
              onPointerLeave={() => {
                stopHold();
                previewOff();
              }}
              onClick={() => {
                // A hold that opened the flyout is not also a click.
                if (open?.slot === s.id) return;
                stopHold();
                pick(id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                stopHold();
                if (more) openAt(s.id, e.currentTarget);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" && more) {
                  e.preventDefault();
                  openAt(s.id, e.currentTarget);
                }
              }}
            >
              <t.Icon size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </Fragment>
        );
      })}
    </nav>
      {/* Outside the rail, so the rail's button sizes don't reach it; fixed, so the rail's scrolling doesn't clip it. */}
      {open && openSlot ? (
        <div className="tool-flyout" ref={flyout} role="menu" aria-label="Related tools" style={{ left: open.x, top: open.y }}>
          {openSlot.tools.map((id) => {
            const t = def(id);
            return (
              <button
                key={id}
                role="menuitemradio"
                aria-checked={tool === id}
                className={tool === id ? "on" : ""}
                title={previews ? undefined : t.hint}
                aria-describedby={preview?.tool === id ? "tool-preview" : undefined}
                onPointerEnter={(e) => {
                  if (e.pointerType !== "touch" && e.buttons === 0) previewOn(id, e.currentTarget, flyout.current);
                }}
                onPointerLeave={previewOff}
                onPointerDown={previewPress}
                // Releasing over an entry after holding the slot picks it, as a click does.
                onPointerUp={() => pick(id)}
                onClick={() => pick(id)}
                onKeyDown={(e) => {
                  const items = [...(flyout.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
                  const at = items.indexOf(e.currentTarget);
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
                  } else if (e.key === "ArrowLeft") {
                    setOpen(null);
                    done();
                  }
                }}
              >
                <span className="flyout-mark" aria-hidden="true">{tool === id ? "▪" : ""}</span>
                <t.Icon size={16} strokeWidth={1.5} aria-hidden="true" />
                <span className="flyout-name">{t.name}</span>
                <span className="flyout-key">{keyOf(id)}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {preview ? <ToolPreview tool={preview.tool} anchor={preview.anchor} /> : null}
    </>
  );
}
