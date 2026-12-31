// The fonts opened or saved lately, newest first: shown on the start page and under File > Open recent.

import { create } from "zustand";

export type RecentFont = { path: string; name: string; at: number };

export const MAX_RECENT = 8;
const KEY = "bilic.recentFonts";

const same = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

/** The list with this font put first; an older entry for the same file is dropped, and the list kept short. */
export function withRecent(list: RecentFont[], font: RecentFont): RecentFont[] {
  return [font, ...list.filter((f) => !same(f.path, font.path))].slice(0, MAX_RECENT);
}

export function withoutRecent(list: RecentFont[], path: string): RecentFont[] {
  return list.filter((f) => !same(f.path, path));
}

/** The file's name without its folder, for a font that has no family name to show. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** The folder a file is in, shortened from the left so its end stays readable. */
export function folderOf(path: string, max = 48): string {
  const parts = path.split(/[\\/]/);
  parts.pop();
  const dir = parts.join(path.includes("\\") ? "\\" : "/");
  return dir.length > max ? `…${dir.slice(dir.length - max + 1)}` : dir;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then the date. */
export function ago(at: number, now: number): string {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function load(): RecentFont[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((f) => f && typeof f.path === "string" && typeof f.name === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

type RecentStore = {
  fonts: RecentFont[];
  note: (path: string, name?: string) => void;
  forget: (path: string) => void;
  clear: () => void;
};

export const useRecent = create<RecentStore>((set, get) => {
  const keep = (fonts: RecentFont[]) => {
    localStorage.setItem(KEY, JSON.stringify(fonts));
    set({ fonts });
  };
  return {
    fonts: typeof localStorage === "undefined" ? [] : load(),
    note: (path, name) => keep(withRecent(get().fonts, { path, name: name?.trim() || fileName(path), at: Date.now() })),
    forget: (path) => keep(withoutRecent(get().fonts, path)),
    clear: () => keep([]),
  };
});
