// Find problems (M17.10): which checks the Validation view runs and their limits, kept between sessions.
import { create } from "zustand";

export interface ProblemCheck {
  code: string;
  label: string;
  scope: "glyph" | "font";
  limit: number | null;
  unit: string | null;
}

export interface CheckSettings {
  /** Checks turned off; everything else runs, so checks added later start on. */
  off: string[];
  /** Limits typed in the checks panel, as typed (checked before they are sent). */
  limits: Record<string, string>;
}

const KEY = "bilic.problemChecks";
const EMPTY: CheckSettings = { off: [], limits: {} };

function stored(): CheckSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return {
      off: Array.isArray(v.off) ? v.off.filter((x: unknown) => typeof x === "string") : [],
      limits: v.limits && typeof v.limits === "object" ? Object.fromEntries(Object.entries(v.limits).map(([k, x]) => [k, String(x)])) : {},
    };
  } catch {
    return EMPTY;
  }
}

export const useCheckSettings = create<CheckSettings & { toggle: (code: string, on: boolean) => void; setLimit: (code: string, v: string) => void; reset: () => void }>(
  (set, get) => {
    const keep = () => localStorage.setItem(KEY, JSON.stringify({ off: get().off, limits: get().limits }));
    return {
      ...(typeof localStorage === "undefined" ? EMPTY : stored()),
      toggle: (code, on) => (set((s) => ({ off: on ? s.off.filter((c) => c !== code) : [...new Set([...s.off, code])] })), keep()),
      setLimit: (code, v) => (set((s) => ({ limits: { ...s.limits, [code]: v } })), keep()),
      reset: () => (set(EMPTY), keep()),
    };
  },
);

/** The font.validate options for these settings, or the problem with a limit. Limits left empty use the default. */
export function validateOptions(checks: ProblemCheck[], s: CheckSettings): { checks?: string[]; limits: Record<string, number>; problem: string | null } {
  const limits: Record<string, number> = {};
  for (const c of checks) {
    const text = (s.limits[c.code] ?? "").trim();
    if (c.limit == null || !text || s.off.includes(c.code)) continue;
    const v = Number(text.replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) return { limits, problem: `${c.label}: the limit must be a number above 0.` };
    limits[c.code] = v;
  }
  const on = checks.filter((c) => !s.off.includes(c.code)).map((c) => c.code);
  return { checks: s.off.length ? on : undefined, limits, problem: null };
}

/** How the limit reads next to its field. */
export const unitLabel = (unit: string | null) => (unit === "units" ? "units" : unit === "degrees" ? "degrees" : unit === "points" ? "points" : "");
