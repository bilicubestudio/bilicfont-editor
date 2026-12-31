// The text in the Metrics view, shared so other places (the kerning list) can show a pair there, and the user's
// own spacing strings.
import { create } from "zustand";

const KEY = "bilicfont.metricsText";
const STRINGS_KEY = "bilicfont.metricsStrings";

export const BUILTIN_STRINGS = ["HOHOH nonon", "HAHVHAVAH", "nnannbnncnn", "/H/O/H/O", "Typography Kerning", "AVAWATAYLTLY"];

function loadStrings(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STRINGS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && s.trim() !== "").slice(0, 50) : [];
  } catch {
    return [];
  }
}

interface MetricsText {
  text: string;
  setText: (text: string) => void;
  /** Spacing strings the user saved, newest last. */
  strings: string[];
  saveString: (s: string) => void;
  removeString: (s: string) => void;
}

export const useMetricsText = create<MetricsText>((set, get) => ({
  text: localStorage.getItem(KEY) ?? BUILTIN_STRINGS[0],
  setText: (text) => {
    localStorage.setItem(KEY, text);
    set({ text });
  },
  strings: loadStrings(),
  saveString: (s) => {
    const t = s.trim();
    if (!t || get().strings.includes(t) || BUILTIN_STRINGS.includes(t)) return;
    const strings = [...get().strings, t].slice(-50);
    localStorage.setItem(STRINGS_KEY, JSON.stringify(strings));
    set({ strings });
  },
  removeString: (s) => {
    const strings = get().strings.filter((x) => x !== s);
    localStorage.setItem(STRINGS_KEY, JSON.stringify(strings));
    set({ strings });
  },
}));
