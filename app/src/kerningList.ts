// The kerning pair list (M14.1): filtering, sorting and the text that shows a pair in context.
import type { KernPair } from "./engine";

export type KernSort = "left" | "right" | "value";

/** Does one side match a filter word: part of the glyph name, or exactly its character. */
function sideMatches(word: string, name: string, unicode: number | null): boolean {
  if (unicode != null && String.fromCodePoint(unicode) === word) return true;
  return name.toLowerCase().includes(word.toLowerCase());
}

/**
 * Pairs that match the filter: one word matches either side ("A" or "acute"), two words match left then right
 * ("T o"). `large` keeps pairs of at least that many units either way.
 */
export function filterPairs(pairs: KernPair[], query: string, large = 0): KernPair[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  return pairs.filter((p) => {
    if (large && Math.abs(p.value) < large) return false;
    if (!words.length) return true;
    if (words.length === 1) return sideMatches(words[0], p.left, p.leftUnicode) || sideMatches(words[0], p.right, p.rightUnicode);
    return sideMatches(words[0], p.left, p.leftUnicode) && sideMatches(words[1], p.right, p.rightUnicode);
  });
}

export function sortPairs(pairs: KernPair[], by: KernSort): KernPair[] {
  const out = [...pairs];
  if (by === "value") out.sort((a, b) => a.value - b.value || a.left.localeCompare(b.left) || a.right.localeCompare(b.right));
  else if (by === "left") out.sort((a, b) => a.left.localeCompare(b.left) || a.right.localeCompare(b.right));
  else out.sort((a, b) => a.right.localeCompare(b.right) || a.left.localeCompare(b.left));
  return out;
}

const isLower = (u: number | null) => u != null && /\p{Ll}/u.test(String.fromCodePoint(u));
const isFigure = (u: number | null) => u != null && /\p{Nd}/u.test(String.fromCodePoint(u));

/** A glyph as preview text: its character when it has a plain one, else "/name " (the space ends the name). */
function token(name: string, unicode: number | null): string {
  if (unicode != null && unicode > 32 && unicode !== 0x2f && !/\s/u.test(String.fromCodePoint(unicode))) {
    return String.fromCodePoint(unicode);
  }
  return `/${name} `;
}

/** Control glyphs around a pair, as type designers check it: HH…HH for capitals, nn…nn for lowercase, 00…00 for figures. */
function control(unicode: number | null): string {
  return isLower(unicode) ? "nn" : isFigure(unicode) ? "00" : "HH";
}

/** Text that shows a pair between control glyphs, e.g. "HHAVHH" or "nnronn". */
export function pairContext(p: Pick<KernPair, "left" | "right" | "leftUnicode" | "rightUnicode">): string {
  return `${control(p.leftUnicode)}${token(p.left, p.leftUnicode)}${token(p.right, p.rightUnicode)}${control(p.rightUnicode)}`;
}

/** A key per pair, for selection. */
export const pairKey = (p: Pick<KernPair, "left" | "right" | "subtable">) => `${p.subtable}\u0000${p.left}\u0000${p.right}`;

/** Glyph names typed into a group: separated by spaces or commas. */
export function parseMembers(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter(Boolean))];
}

/**
 * Groups after taking suggestions: a suggestion that joins a group adds its glyphs to that group, a new one
 * becomes a group. A glyph already in a group on this side stays where it is; a new group left with fewer than
 * two glyphs is dropped.
 */
export function mergeSuggestions(groups: string[][], picked: { glyphs: string[]; joins: string | null }[]): string[][] {
  const out = groups.map((g) => [...g]);
  const taken = new Set(out.flat());
  for (const s of picked) {
    const free = s.glyphs.filter((g) => !taken.has(g));
    if (s.joins) {
      const home = out.find((g) => `@${g[0]}` === s.joins);
      if (!home) continue;
      home.push(...free);
    } else {
      if (free.length < 2) continue;
      out.push(free);
    }
    free.forEach((g) => taken.add(g));
  }
  return out;
}

/** Group kerning as list rows, so the pair list shows it next to glyph pairs. */
export function groupRows(pairs: { left: string; right: string; value: number }[], subtable: string): KernPair[] {
  return pairs.map((p) => ({
    left: p.left, right: p.right, value: p.value, subtable, leftUnicode: null, rightUnicode: null,
    active: true, missing: false, group: true,
  }));
}

/** Proof strings for one glyph, as type designers check spacing and kerning: between control glyphs, then next to
 * every capital, lowercase letter, figure and punctuation mark. */
export function proofStrings(name: string, unicode: number | null): { label: string; text: string }[] {
  const x = token(name, unicode);
  const around = (chars: string) => x + [...chars].map((c) => c + x).join("");
  const ctrl = isLower(unicode) ? "non" : isFigure(unicode) ? "010" : "HOH";
  return [
    { label: `${ctrl} ${name} ${ctrl}`, text: `${ctrl}${x}${ctrl}${x}${ctrl}` },
    { label: `${name} with capitals`, text: around("ABCDEFGHIJKLMNOPQRSTUVWXYZ") },
    { label: `${name} with lowercase`, text: around("abcdefghijklmnopqrstuvwxyz") },
    { label: `${name} with figures`, text: around("0123456789") },
    { label: `${name} with punctuation`, text: around(".,:;-'\"?!()") },
  ];
}
