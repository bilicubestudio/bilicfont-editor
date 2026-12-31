// Glyph names and Unicode values as typed by hand; no app state, so tests can import it.

/** PostScript glyph names, as the engine checks them. */
export const GLYPH_NAME = /^[A-Za-z_.][A-Za-z0-9_.]{0,62}$/;

/** Why a glyph name can't be used, or null when it can. */
export function nameProblem(name: string, taken: (n: string) => boolean): string | null {
  if (!name) return "Type a name.";
  if (/^[0-9]/.test(name)) return "A glyph name can't start with a digit.";
  if (name.length > 63) return "A glyph name has at most 63 characters.";
  if (!GLYPH_NAME.test(name)) return "Use letters, digits, '.' and '_' only.";
  if (taken(name)) return `There is already a glyph named ${name}.`;
  return null;
}

/**
 * A Unicode value typed by hand: "0041", "U+0041", "u0041", "0x41", or the character itself ("A", "é").
 * Empty means none (null); anything else that doesn't read as a code point is undefined.
 */
export function parseUnicode(text: string): number | null | undefined {
  const t = text.trim();
  if (!t) return null;
  const chars = [...t];
  if (chars.length === 1 && !/^[0-9A-Fa-f]$/.test(t)) return t.codePointAt(0)!;
  const m = /^(?:U\+|u|0x)?([0-9A-Fa-f]{1,6})$/.exec(t);
  if (!m) return undefined;
  const v = parseInt(m[1], 16);
  return v <= 0x10ffff ? v : undefined;
}

export const formatUnicode = (u: number | null | undefined) =>
  u == null ? "" : u.toString(16).toUpperCase().padStart(4, "0");

/** The text that stands for a glyph's character in the grid and behind the editor outline, or null when it has
 * none worth showing: a combining mark sits on a dotted circle, the way Unicode charts show it; spaces and
 * control characters show nothing. */
export function sampleText(unicode: number | null | undefined): string | null {
  if (unicode == null) return null;
  const ch = String.fromCodePoint(unicode);
  if (/\p{M}/u.test(ch)) return `\u25CC${ch}`;
  return /\p{L}|\p{N}|\p{P}|\p{S}/u.test(ch) ? ch : null;
}
