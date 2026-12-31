// The family of masters each open font belongs to (M15), fetched from the engine and refreshed on family events.
import { useEffect } from "react";
import { create } from "zustand";
import { engine, type CompatReport, type Family } from "./engine";

interface FamilyState {
  /** fontId → its family, or null when it is in none. Missing until asked for. */
  byFont: Record<string, Family | null>;
  load: (fontId: string) => Promise<Family | null>;
  /** A family changed: refresh every font we know about. */
  refreshAll: () => Promise<void>;
  put: (family: Family) => void;
  /** The last compatibility check of each family. */
  compat: Record<string, CompatReport>;
  setCompat: (report: CompatReport) => void;
  /** The result of the last variable font export of each family, shown in the Masters panel. */
  exported: Record<string, string>;
  setExported: (familyId: string, text: string) => void;
}

export const useFamily = create<FamilyState>((set, get) => ({
  byFont: {},
  load: async (fontId) => {
    const fam = await engine.familyOfFont(fontId).catch(() => null);
    set((s) => ({ byFont: { ...s.byFont, [fontId]: fam } }));
    return fam;
  },
  refreshAll: async () => {
    await Promise.all(Object.keys(get().byFont).map((id) => get().load(id)));
  },
  compat: {},
  setCompat: (report) => set((s) => ({ compat: { ...s.compat, [report.familyId]: report } })),
  exported: {},
  setExported: (familyId, text) => set((s) => ({ exported: { ...s.exported, [familyId]: text } })),
  put: (family) =>
    set((s) => {
      const byFont = { ...s.byFont };
      for (const [id, f] of Object.entries(byFont)) if (f?.id === family.id) byFont[id] = null;
      for (const m of family.masters) if (m.fontId) byFont[m.fontId] = family;
      return { byFont };
    }),
}));

/** The family this font is a master of (loaded once if not known yet), or null. */
export function useFontFamily(fontId: string) {
  const fam = useFamily((s) => s.byFont[fontId]);
  useEffect(() => {
    if (fontId && fam === undefined) useFamily.getState().load(fontId);
  }, [fam, fontId]);
  return fam ?? null;
}

/** Axis values as a short label: "Weight 700", "Weight 700, Width 75". */
export const locationLabel = (fam: Family, loc: Record<string, number>) => fam.axes.map((a) => `${a.name} ${loc[a.name] ?? a.default}`).join(", ");

const NONE: ReadonlySet<string> = new Set();
const cache = new WeakMap<CompatReport, Set<string>>();

/** Glyphs of this font's family that do not interpolate (from the last check), to mark them in the grid. */
export function useIncompatible(fontId: string | undefined): ReadonlySet<string> {
  return useFamily((s) => {
    const fam = fontId ? s.byFont[fontId] : null;
    const report = fam ? s.compat[fam.id] : undefined;
    if (!report) return NONE;
    let set = cache.get(report);
    if (!set) cache.set(report, (set = new Set(Object.keys(report.incompatible))));
    return set;
  });
}
