// Glyph tabs: the glyphs open in the editor, in tab order. The active one is the doc's `editing` glyph.

/** Open a glyph: an open tab becomes active; a new one goes right after the active tab. */
export function openTab(tabs: string[], active: string | null, name: string): string[] {
  if (tabs.includes(name)) return tabs;
  const at = active ? tabs.indexOf(active) : -1;
  return at < 0 ? [...tabs, name] : [...tabs.slice(0, at + 1), name, ...tabs.slice(at + 1)];
}

/** Close a tab; when it was active, the tab to its right (else left) becomes active, or none. */
export function closeTab(tabs: string[], active: string | null, name: string): { tabs: string[]; active: string | null } {
  const at = tabs.indexOf(name);
  if (at < 0) return { tabs, active };
  const rest = tabs.filter((t) => t !== name);
  if (active !== name) return { tabs: rest, active };
  return { tabs: rest, active: rest[at] ?? rest[at - 1] ?? null };
}

/** Show another glyph in the active tab (next / previous glyph); a tab already holding it is dropped. */
export function replaceTab(tabs: string[], active: string | null, name: string): string[] {
  const at = active ? tabs.indexOf(active) : -1;
  if (at < 0) return openTab(tabs, active, name);
  return tabs.map((t, i) => (i === at ? name : t)).filter((t, i) => t !== name || i === at);
}

/** Follow a rename, or drop the tab of a glyph that is gone (to = null). */
export function renameTab(tabs: string[], from: string, to: string | null): string[] {
  return tabs.flatMap((t) => (t === from ? (to ? [to] : []) : [t]));
}

/** Names after a rename of many glyphs at once (all at the same time, so swaps work); names not in `map` stay. */
export function renameAll(names: string[], map: ReadonlyMap<string, string>): string[] {
  return names.map((n) => map.get(n) ?? n);
}
