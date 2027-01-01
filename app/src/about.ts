// Help > About: what the dialog says, kept apart from the component so it can be tested.
import { create } from "zustand";

export const SOURCE_URL = "https://github.com/bilicubestudio/bilicfont-editor";
export const GPL_URL = "https://www.gnu.org/licenses/gpl-3.0.html";
export const FONTFORGE_URL = "https://fontforge.org";
export const COPYRIGHT = "Copyright © 2026–2027 Bilicube Studio";

export interface Component { name: string; use: string; license: string }

/** Plain text of a Markdown table cell: links keep their text, code marks go. */
function cellText(cell: string): string {
  return cell.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/`/g, "").trim();
}

/** The component table of THIRD-PARTY-NOTICES.md, for the About dialog: one entry per row under its header. */
export function parseComponents(notices: string): Component[] {
  const rows: Component[] = [];
  let inTable = false;
  for (const line of notices.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("|")) {
      if (inTable && rows.length) break;
      continue;
    }
    const cells = t.slice(1, t.endsWith("|") ? -1 : undefined).split("|").map(cellText);
    if (cells.length < 3) continue;
    if (!inTable) {
      inTable = cells[0].toLowerCase() === "component";
      continue;
    }
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    rows.push({ name: cells[0], use: cells[1], license: cells.slice(2).join(" | ") });
  }
  return rows;
}

/** The status bar's engine indicator: its label, and a tooltip naming the FontForge version once it is known. */
export function engineLabel(status: "starting" | "ready" | "down", fontforgeVersion: string | null) {
  const text = status === "ready" ? "Engine ready" : status === "starting" ? "Starting engine…" : "Engine stopped";
  const title = fontforgeVersion ? `Engine: FontForge ${fontforgeVersion}` : "Engine: FontForge";
  return { text, title };
}

export const useAbout = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
