// Autosave (M13.9): every few minutes, a copy of each unsaved font goes to the app's data folder, never over the
// user's file. The copy goes once the font is saved or closed on purpose; after a crash the app offers it back.
import { create } from "zustand";
import type { RecoveryCopy } from "./engine";

export const AUTOSAVE_MS = 3 * 60 * 1000;

export interface AutosaveDoc {
  id: string;
  dirty: boolean;
  /** Counts the font's changes, so a font that hasn't changed since its last copy is skipped. */
  changes: number;
}

/** The copy autosave keeps for an open font: its name and the change count it was made at. */
export interface Backed {
  key: string;
  changes: number;
}

/** What one autosave round does: copy unsaved fonts that changed since their copy, drop copies of saved fonts. */
export function planAutosave(docs: AutosaveDoc[], backed: Record<string, Backed>): { save: string[]; discard: string[] } {
  const save: string[] = [];
  const discard: string[] = [];
  for (const d of docs) {
    const b = backed[d.id];
    if (d.dirty && (!b || b.changes !== d.changes)) save.push(d.id);
    else if (!d.dirty && b) discard.push(d.id);
  }
  return { save, discard };
}

/** Name of a font's copy: this run of the app, then the engine's font id, so runs never overwrite each other. */
export function recoveryKey(run: string, fontId: string): string {
  return `${run}-${fontId}`.replace(/[^A-Za-z0-9_-]/g, "_");
}

/** "just now", "5 minutes ago", "2 hours ago", or the date for older copies. */
export function ageText(savedAt: number, now: number = Date.now() / 1000): string {
  const s = Math.max(0, now - savedAt);
  if (s < 60) return "just now";
  if (s < 3600) {
    const m = Math.round(s / 60);
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  if (s < 86400) {
    const h = Math.round(s / 3600);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  return new Date(savedAt * 1000).toLocaleString();
}

interface AutosaveState {
  /** Copies left over from a run that ended without saving: shown in the recovery dialog. */
  offered: RecoveryCopy[];
  setOffered: (offered: RecoveryCopy[]) => void;
}

export const useAutosave = create<AutosaveState>((set) => ({
  offered: [],
  setOffered: (offered) => set({ offered }),
}));
