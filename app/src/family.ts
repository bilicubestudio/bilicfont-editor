// The family of masters each open font belongs to (M15), fetched from the engine and refreshed on family events.
import { create } from "zustand";
import { engine, type Family } from "./engine";

interface FamilyState {
  /** fontId → its family, or null when it is in none. Missing until asked for. */
  byFont: Record<string, Family | null>;
  load: (fontId: string) => Promise<Family | null>;
  /** A family changed: refresh every font we know about. */
  refreshAll: () => Promise<void>;
  put: (family: Family) => void;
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
  put: (family) =>
    set((s) => {
      const byFont = { ...s.byFont };
      for (const [id, f] of Object.entries(byFont)) if (f?.id === family.id) byFont[id] = null;
      for (const m of family.masters) if (m.fontId) byFont[m.fontId] = family;
      return { byFont };
    }),
}));

/** Axis values as a short label: "Weight 700", "Weight 700, Width 75". */
export const locationLabel = (fam: Family, loc: Record<string, number>) => fam.axes.map((a) => `${a.name} ${loc[a.name] ?? a.default}`).join(", ");
