// Character sets for Glyph › Add glyphs, and the parser for a custom list. The engine names each new glyph by its
// standard (AGL) name, such as Aacute, or uniXXXX where there is none.

export interface GlyphSet {
  id: string;
  label: string;
  unicodes: number[];
}

/** Code points from a to b, both included. */
export const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i);

const BASIC_LATIN = range(0x20, 0x7e);

/** Vietnamese: the letters with tone marks, the extra vowels and đ, the five tone marks themselves and the đồng sign. */
const VIETNAMESE = [
  // From Latin-1: À Á Â Ã È É Ê Ì Í Ò Ó Ô Õ Ù Ú Ý, upper and lower case.
  ...[0xc0, 0xc1, 0xc2, 0xc3, 0xc8, 0xc9, 0xca, 0xcc, 0xcd, 0xd2, 0xd3, 0xd4, 0xd5, 0xd9, 0xda, 0xdd].flatMap((u) => [u, u + 0x20]),
  0x102, 0x103, 0x110, 0x111, 0x128, 0x129, 0x168, 0x169, // Ă ă Đ đ Ĩ ĩ Ũ ũ
  0x1a0, 0x1a1, 0x1af, 0x1b0, // Ơ ơ Ư ư
  ...range(0x1ea0, 0x1ef9),
  0x300, 0x301, 0x303, 0x309, 0x323, // grave, acute, tilde, hook above, dot below
  0x20ab, // ₫
];

/** Punctuation, currency and maths that most text fonts carry beyond Latin-1. */
const SYMBOLS = [
  0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, // dashes and quotes
  0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x2044, // † ‡ • … ‰ ‹ › ⁄
  0x20ac, 0x20b9, 0x20ba, 0x20bd, 0x2122, 0x2116, 0x2113, 0x212e, // € ₹ ₺ ₽ ™ № ℓ ℮
  0x2190, 0x2191, 0x2192, 0x2193, // arrows
  0x2202, 0x2206, 0x220f, 0x2211, 0x2212, 0x2215, 0x221a, 0x221e, 0x222b, // ∂ ∆ ∏ ∑ − ∕ √ ∞ ∫
  0x2248, 0x2260, 0x2264, 0x2265, 0x25ca, 0x2126, // ≈ ≠ ≤ ≥ ◊ Ω
  0x2070, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079, // superior figures beside ¹ ² ³
  0x2080, ...range(0x2081, 0x2089), // inferior figures
  0x2153, 0x2154, 0x215b, 0x215c, 0x215d, 0x215e, // ⅓ ⅔ ⅛ ⅜ ⅝ ⅞
];

export const GLYPH_SETS: GlyphSet[] = [
  { id: "basic-latin", label: "Basic Latin", unicodes: BASIC_LATIN },
  { id: "latin-1", label: "Latin-1 Supplement", unicodes: range(0xa0, 0xff) },
  { id: "latin-ext-a", label: "Latin Extended-A", unicodes: range(0x100, 0x17f) },
  { id: "vietnamese", label: "Vietnamese", unicodes: VIETNAMESE },
  { id: "symbols", label: "Punctuation and symbols", unicodes: SYMBOLS },
  { id: "combining", label: "Combining accents", unicodes: range(0x300, 0x36f) },
];

/** The most code points one custom list may add: a whole CJK block is far beyond a font editor's grid. */
/** What text fonts for Western Europe carry beyond Latin-1: the Windows Western letters (Œ œ Š š Ž ž Ÿ ƒ),
 * dotless i, the spacing accents that accented letters are built from, and the common punctuation and currency. */
const WESTERN_EXTRAS = [
  0x152, 0x153, 0x160, 0x161, 0x178, 0x17d, 0x17e, 0x192, 0x131, // Œ œ Š š Ÿ Ž ž ƒ ı
  0x2c6, 0x2c7, 0x2d8, 0x2d9, 0x2da, 0x2db, 0x2dc, 0x2dd, // ˆ ˇ ˘ ˙ ˚ ˛ ˜ ˝
  0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, // dashes and quotes
  0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x2044, // † ‡ • … ‰ ‹ › ⁄
  0x20ac, 0x2122, 0x2212, // € ™ −
];

/** A starting set for a new font; each one holds everything of the ones before it. */
export interface StarterSet {
  id: string;
  label: string;
  /** Who it is for, in a few words. */
  covers: string;
  unicodes: number[];
  /** A few characters to show what is in it. */
  sample: string;
}

const union = (...lists: number[][]) => [...new Set(lists.flat())].sort((a, b) => a - b);
const WESTERN = union(BASIC_LATIN, range(0xa0, 0xff), WESTERN_EXTRAS);
const PAN_EUROPEAN = union(WESTERN, range(0x100, 0x17f), [0x218, 0x219, 0x21a, 0x21b]); // with Ș ș Ț ț for Romanian

export const STARTER_SETS: StarterSet[] = [
  { id: "basic-latin", label: "Basic Latin", covers: "English, code and URLs", unicodes: BASIC_LATIN, sample: "Aa Bb 0 1 & ? @" },
  { id: "western", label: "Western European", covers: "French, German, Spanish, Portuguese, Italian, Dutch, the Nordic languages; the usual retail set", unicodes: WESTERN, sample: "À é ñ ö ß Œ € “ ” …" },
  { id: "pan-european", label: "Pan-European Latin", covers: "adds Central and Eastern Europe and Turkish: Polish, Czech, Hungarian, Romanian, Croatian, Turkish, Baltic", unicodes: PAN_EUROPEAN, sample: "Ą č ę ğ ł ő ř ș ž" },
  { id: "pan-european-vi", label: "Pan-European + Vietnamese", covers: "adds Vietnamese, with its tone marks", unicodes: union(PAN_EUROPEAN, VIETNAMESE), sample: "Ạ ầ ế ỗ ư ợ ₫" },
  {
    id: "everything",
    label: "Everything",
    covers: "adds arrows, maths, more currencies, superior and inferior figures, fractions and the combining accents",
    unicodes: union(PAN_EUROPEAN, VIETNAMESE, SYMBOLS, range(0x300, 0x36f)),
    sample: "₹ ∞ ≠ ⅓ ² ← ◌́",
  },
];

export const CUSTOM_LIMIT = 5000;

/**
 * Code points in a custom list. Words like U+00E9 or U+0400-04FF (U+ optional on the end of a range) are code points
 * and ranges; anything else is read character by character. Spaces and line breaks separate words and are not added.
 * Returns the unique code points in order, or an error message.
 */
export function parseCustom(text: string): { unicodes: number[]; error?: string } {
  const out = new Set<number>();
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const m = /^U\+([0-9A-F]{1,6})(?:-(?:U\+)?([0-9A-F]{1,6}))?,?$/i.exec(word);
    if (m) {
      const a = parseInt(m[1], 16);
      const b = m[2] ? parseInt(m[2], 16) : a;
      if (a > 0x10ffff || b > 0x10ffff) return { unicodes: [], error: `${word} is beyond U+10FFFF.` };
      if (b < a) return { unicodes: [], error: `${word}: the range ends before it starts.` };
      if (b - a >= CUSTOM_LIMIT) return { unicodes: [], error: `${word} is more than ${CUSTOM_LIMIT} characters.` };
      for (let u = a; u <= b; u++) out.add(u);
    } else {
      for (const ch of word) out.add(ch.codePointAt(0)!);
    }
    if (out.size > CUSTOM_LIMIT) return { unicodes: [], error: `More than ${CUSTOM_LIMIT} characters at once.` };
  }
  return { unicodes: [...out] };
}
