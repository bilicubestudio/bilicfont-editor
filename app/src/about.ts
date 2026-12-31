// Help > About: what the dialog says, kept apart from the component so it can be tested.
import { create } from "zustand";

export const SOURCE_URL = "https://github.com/bilicubestudio/bilicfont-editor";
export const GPL_URL = "https://www.gnu.org/licenses/gpl-3.0.html";
export const FONTFORGE_URL = "https://fontforge.org";
export const COPYRIGHT = "Copyright © 2026 Bilicube Studio";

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
