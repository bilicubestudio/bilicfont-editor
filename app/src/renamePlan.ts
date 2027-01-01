// Glyph → Rename many: the new name of each glyph, as the engine's glyph.massRename makes it. No app state, so tests
// can import it; the dialog uses it to show what will happen before anything changes.

export interface MassRename {
  prefix: string;
  suffix: string;
  find: string;
  replace: string;
}

export const massName = (name: string, o: MassRename) => o.prefix + (o.find ? name.split(o.find).join(o.replace) : name) + o.suffix;

// PostScript glyph names, as the engine checks them.
const NAME = /^[A-Za-z_.][A-Za-z0-9_.]{0,62}$/;

/**
 * The renames, and the first problem if there is one: a name that is not valid, two glyphs given one name, or a
 * name another glyph (one that keeps its name) already has.
 */
export function planRename(names: string[], all: Iterable<string>, o: MassRename): { pairs: [string, string][]; problem: string | null } {
  const pairs = names.map((n): [string, string] => [n, massName(n, o)]).filter(([a, b]) => a !== b);
  const moving = new Set(pairs.map(([a]) => a));
  const taken = new Set([...all].filter((n) => !moving.has(n)));
  const seen = new Map<string, string>();
  for (const [from, to] of pairs) {
    if (!NAME.test(to)) return { pairs, problem: `"${to}" is not a valid glyph name: letters, digits, . and _, not starting with a digit.` };
    if (seen.has(to)) return { pairs, problem: `${seen.get(to)} and ${from} would both be named ${to}.` };
    if (taken.has(to)) return { pairs, problem: `${from} cannot become ${to}: a glyph has that name.` };
    seen.set(to, from);
  }
  return { pairs, problem: null };
}
