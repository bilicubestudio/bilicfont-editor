// Command palette (Ctrl+K) and shortcut sheet (Ctrl+/): the commands come from the menu bar, so there is one list.
import { create } from "zustand";
import type { Item, Menu } from "./components/MenuBar";

export interface Command {
  /** What the palette shows, e.g. "Select › All". */
  label: string;
  /** The menu it lives in, e.g. "Edit". */
  menu: string;
  shortcut?: string;
  run: () => unknown;
}

/** Every command of the menu bar that can run now, with its submenu path in the label. */
export function commandsOf(menus: Menu[]): Command[] {
  const out: Command[] = [];
  const walk = (items: Item[], menu: string, prefix: string) => {
    for (const it of items) {
      if (it === "sep" || it.disabled) continue;
      const label = prefix ? `${prefix} › ${it.label}` : it.label;
      if ("sub" in it) walk(it.sub, menu, label);
      else out.push({ label, menu, shortcut: it.shortcut, run: it.run });
    }
  };
  for (const m of menus) if (!m.later) walk(m.items, m.title, "");
  return out;
}

/**
 * How well `query` matches `text`: its letters in order, with bonuses for a match at the start of a word and for
 * letters next to each other. null when it doesn't match. Higher is better.
 */
export function score(query: string, text: string): number | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return 0;
  const t = text.toLowerCase();
  const isStart = (i: number) => i === 0 || /[\s›/(:-]/.test(t[i - 1]);
  // The query as one piece: best at the start of a word ("rem" in "Remove overlap").
  const whole = t.indexOf(q);
  if (whole >= 0) return (isStart(whole) ? 200 : 100) - t.length * 0.01;
  // Otherwise its letters in order, the first at the start of a word ("rov" for "Remove overlap").
  let at = 0;
  let total = 0;
  let last = -2;
  for (const ch of q) {
    let i = t.indexOf(ch, at);
    // The first letter must start a word, so "rem" doesn't match "woRkspacE: Mine".
    if (last === -2) while (i >= 0 && !isStart(i)) i = t.indexOf(ch, i + 1);
    if (i < 0) return null;
    const wordStart = isStart(i);
    total += 1 + (wordStart ? 3 : 0) + (i === last + 1 ? 2 : 0);
    last = i;
    at = i + 1;
  }
  // Shorter labels win ties: "Copy" before "Copy outline" for "copy".
  return total - t.length * 0.01;
}

export function search(commands: Command[], query: string, limit = 50): Command[] {
  if (!query.trim()) return commands.slice(0, limit);
  return commands
    .map((c) => ({ c, s: Math.max(score(query, c.label) ?? -1, (score(query, `${c.menu} ${c.label}`) ?? -1) - 1) }))
    .filter((r) => r.s >= 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((r) => r.c);
}

/** A glyph to jump to: ">a" by character, "/Aacute" by name. null when the query is a command search. */
export function glyphQuery(query: string): { by: "char" | "name"; text: string } | null {
  if (query.startsWith(">")) return { by: "char", text: query.slice(1) };
  if (query.startsWith("/")) return { by: "name", text: query.slice(1).trim() };
  return null;
}

/** The glyphs a glyph query finds, best first: exact matches, then names that start with it, then that contain it. */
export function findGlyphs(glyphs: { name: string; unicode: number | null }[], q: { by: "char" | "name"; text: string }, limit = 50) {
  if (q.by === "char") {
    const cp = q.text ? q.text.codePointAt(0) : undefined;
    if (cp === undefined) return [];
    return glyphs.filter((g) => g.unicode === cp).slice(0, limit);
  }
  const t = q.text.toLowerCase();
  if (!t) return glyphs.slice(0, limit);
  const rank = (n: string) => (n === t ? 0 : n.startsWith(t) ? 1 : n.includes(t) ? 2 : 3);
  return glyphs
    .map((g) => ({ g, r: rank(g.name.toLowerCase()) }))
    .filter((x) => x.r < 3)
    .sort((a, b) => a.r - b.r || a.g.name.length - b.g.name.length)
    .slice(0, limit)
    .map((x) => x.g);
}

interface PaletteState {
  open: "palette" | "shortcuts" | null;
  show: (which: "palette" | "shortcuts") => void;
  hide: () => void;
}

export const usePalette = create<PaletteState>((set) => ({
  open: null,
  show: (which) => set({ open: which }),
  hide: () => set({ open: null }),
}));
