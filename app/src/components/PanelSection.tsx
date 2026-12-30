// A titled part of the glyph editor's side panel that folds away. What the user opened or closed is remembered
// per section; until then it opens when it has something in it.
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

const KEY = "bilic.panel";

function remembered(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function PanelSection(props: {
  id: string;
  title: string;
  children: ReactNode;
  /** Open when the user hasn't chosen; e.g. only when the section has content. */
  defaultOpen?: boolean;
  /** Opens the section when this turns true, such as when its item gets selected on the canvas. */
  openWhen?: boolean;
  /** A short count shown beside the title, useful while folded. */
  count?: number;
}) {
  const { id, title, children, defaultOpen = true, openWhen = false, count } = props;
  const [open, setOpen] = useState<boolean | undefined>(() => remembered()[id]);
  useEffect(() => {
    if (openWhen) setOpen(true);
  }, [openWhen]);
  const shown = open ?? defaultOpen;
  const toggle = () => {
    const all = remembered();
    all[id] = !shown;
    localStorage.setItem(KEY, JSON.stringify(all));
    setOpen(!shown);
  };
  const Chevron = shown ? ChevronDown : ChevronRight;
  return (
    <section className="panel-section">
      <h3>
        <button
          type="button"
          className="section-head"
          aria-expanded={shown}
          // A click keeps focus where it was (the canvas), so tool shortcuts keep working; Tab still reaches it.
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggle}
        >
          <Chevron size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>{title}</span>
          {count ? <span className="section-count">{count}</span> : null}
        </button>
      </h3>
      {shown ? <div className="section-body">{children}</div> : null}
    </section>
  );
}
