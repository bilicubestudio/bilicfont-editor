// App-wide preferences that have no other home (M19.7). Settings that belong to a view (snapping, grid labels,
// handles) stay in that view's store; Edit > Preferences shows them all in one place.
import { create } from "zustand";

const KEY = "bilic.prefs";

/** Minutes between autosave rounds; 0 turns the timer off (fonts are still copied as the window closes). */
export const AUTOSAVE_CHOICES = [0, 1, 3, 5, 10, 15] as const;

export interface Prefs {
  autosaveMinutes: number;
  /** Look for a new version a few seconds after start (installed builds only). */
  checkUpdates: boolean;
  /** Open Window > Warnings by itself when the engine reports an error. */
  showWarnings: boolean;
}

export const DEFAULT_PREFS: Prefs = { autosaveMinutes: 3, checkUpdates: true, showWarnings: false };

/** Stored preferences, with anything missing or out of range set to its default. */
export function readPrefs(raw: string | null): Prefs {
  let v: Partial<Prefs> = {};
  try {
    v = raw ? JSON.parse(raw) : {};
  } catch {
    v = {};
  }
  const minutes = Number(v.autosaveMinutes);
  return {
    autosaveMinutes: (AUTOSAVE_CHOICES as readonly number[]).includes(minutes) ? minutes : DEFAULT_PREFS.autosaveMinutes,
    checkUpdates: typeof v.checkUpdates === "boolean" ? v.checkUpdates : DEFAULT_PREFS.checkUpdates,
    showWarnings: typeof v.showWarnings === "boolean" ? v.showWarnings : DEFAULT_PREFS.showWarnings,
  };
}

export const usePrefs = create<Prefs & { set: (p: Partial<Prefs>) => void; reset: () => void }>((set, get) => ({
  ...readPrefs(typeof localStorage === "undefined" ? null : localStorage.getItem(KEY)),
  set: (p) => {
    const next = readPrefs(JSON.stringify({ ...pick(get()), ...p }));
    localStorage.setItem(KEY, JSON.stringify(next));
    set(next);
  },
  reset: () => {
    localStorage.removeItem(KEY);
    set(DEFAULT_PREFS);
  },
}));

function pick(p: Prefs): Prefs {
  return { autosaveMinutes: p.autosaveMinutes, checkUpdates: p.checkUpdates, showWarnings: p.showWarnings };
}

/** Edit > Preferences: open or closed, and the section shown. */
export type PrefsTab = "general" | "editor" | "grid" | "shortcuts";
export const usePrefsDialog = create<{ open: boolean; tab: PrefsTab; show: (open: boolean, tab?: PrefsTab) => void }>((set) => ({
  open: false,
  tab: "general",
  show: (open, tab) => set((s) => ({ open, tab: tab ?? s.tab })),
}));
