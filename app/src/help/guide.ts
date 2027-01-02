// Help > User guide (F1): short topics on how the app works. Kept in the app so it works offline and matches
// this version. Text format: blank lines split paragraphs, "- " starts a list item, "### " a subheading,
// **bold**, and `key` for keys and menu names.

export interface GuideTopic {
  id: string;
  title: string;
  body: string;
}

export const GUIDE: GuideTopic[] = [
  {
    id: "start",
    title: "Getting started",
    body: `BilicFont Editor makes and edits fonts. FontForge does the font work underneath; you draw, space and check the letters here.

### Open or start a font
- \`File > New font\` (Ctrl+N) starts an empty font. You can pick a starter set of characters, such as Basic Latin.
- \`File > Open\` (Ctrl+O) opens .bfp projects, FontForge .sfd files, and OTF, TTF, WOFF, WOFF2 and UFO fonts.
- The start page lists the fonts you opened recently.

### Save and export
- \`File > Save\` (Ctrl+S) keeps everything you are working on: layers, guides, colours, notes. Use .bfp, or .sfd to keep working in FontForge.
- \`File > Export font\` (Ctrl+E) makes the font people install or put on a website: OTF, TTF, WOFF or WOFF2. Export doesn't replace saving, so save your work as well.`,
  },
  {
    id: "font-window",
    title: "The font window",
    body: `Each open font has six views, switched with the tabs under the menu bar or Ctrl+1 to Ctrl+6:

- **Glyphs**: every glyph as a cell. Double-click a cell to draw it.
- **Metrics**: spacing and kerning on a line of text.
- **Preview**: type text and see it set in the font.
- **Features**: OpenType features such as liga and kern, as feature code.
- **Validation**: finds problems such as open contours, wrong directions and missing extrema, and fixes many of them.
- **Design**: the font's design settings and the glyphs built from them.

### The glyph grid
- Click to select, Shift-click for a range, Ctrl-click to add one glyph. Right-click opens the actions for the selection.
- \`View > Glyph grid\` sets each cell's caption (character and name, glyph name, Unicode value or glyph index) and the lines drawn in it.
- The slider at the right of the bar changes the cell size.
- \`View > Go to glyph\` (Ctrl+Alt+G) finds a glyph by name, by character or by code point such as U+00E9.`,
  },
  {
    id: "drawing",
    title: "Drawing glyphs",
    body: `Double-click a glyph to open it in the editor. The tool rail is on the left and the panels are on the right.

### Main tools
- \`V\` Selection moves whole contours. \`A\` Direct Selection moves single points and handles.
- \`P\` Pen draws curves: click for a corner, drag for a smooth point. Click the first point to close the contour.
- \`M\` Rectangle and \`L\` Ellipse draw shapes. \`N\` Pencil and \`B\` Brush draw freehand.
- \`R\` Rotate, \`O\` Reflect and \`S\` Scale transform the selection. \`E\` Free Transform does all three.
- \`H\` Hand pans and \`Z\` Zoom zooms. Space held down pans with any tool.

### Shape and stroke
The editor bar switches between **Shape** (filled outlines, what a font contains) and **Stroke** (a centre line with a pen width, expanded into an outline). Shift+X swaps the picked contours between the two.

### Guides in the editor
The lines show the baseline, x-height, cap height, ascender and descender, and the glyph's left and right edges. A pale sample letter shows what an empty glyph usually looks like; turn it off in Preferences.`,
  },
  {
    id: "from-illustrator",
    title: "Coming from Illustrator",
    body: `If you draw in Adobe Illustrator, most of what you know works here. A glyph is like one artboard: its shapes are the objects, and the font keeps only their outlines.

### Fill works as in Illustrator
- Every shape you draw is filled, and a shape laid over another adds to it. It doesn't matter which way you drew it.
- A hole, like the one in O, is a shape wholly inside another with its direction reversed: pick it and use \`Reverse direction\` in the Path panel. Reverse it again to fill it. This is how a compound path makes its holes.
- \`Pathfinder\` has Unite, Minus Front, Intersect and Exclude. It works on objects: an O with its hole counts as one, and so does a group.

### Groups and the Objects panel
- \`Ctrl+G\` groups the picked shapes and \`Ctrl+Shift+G\` ungroups them. A click with the Selection tool picks the whole group.
- Double-click a group to work inside it (isolation mode). Press Esc, or double-click outside, to leave.
- \`Window > Objects\` (or \`Element > Objects panel\`) lists the groups and shapes, front first. Drag a row to change the stacking order, double-click its name to rename it, and use the eye and lock to hide or lock it.
- \`Ctrl+3\` hides and \`Ctrl+2\` locks the selection; \`Ctrl+Alt+3\` and \`Ctrl+Alt+2\` show and unlock everything. Hidden shapes are still in the font when you export it; the export check lists them.

### Tools with the same keys
- \`V\` Selection, \`A\` Direct Selection, \`P\` Pen, \`M\` Rectangle, \`L\` Ellipse, \`N\` Pencil, \`B\` Brush, \`R\` Rotate, \`O\` Reflect, \`S\` Scale, \`E\` Free Transform, \`H\` Hand and \`Z\` Zoom.
- Alt+drag copies. Alt+click with Rotate, Reflect or Scale opens exact values, with a Copy button.
- \`Align\` moves groups, and shapes with their holes, as one object each.
- Snapping pulls points and the selection box onto points, paths, guides and the font's lines. Turn it on or off with \`View > Snap\` or \`Snap\` in the status bar.

### What is different in a font
- The lines in the editor are the font's metrics: baseline, x-height, cap height, ascender and descender. Letters sit on the baseline.
- The glyph's width (the two edge lines) is how much space it takes on a line of text. See Spacing and kerning.
- Fonts have no colours, strokes or effects of their own: a stroke is turned into an outline when the font is exported. Colour fonts are the exception (see Colour fonts).`,
  },
  {
    id: "spacing",
    title: "Spacing and kerning",
    body: `Each glyph has an advance width: the space it takes on a line, with a side bearing on each side of the drawing.

- In the editor, drag the right edge line or type the width in the Glyph panel.
- \`Metrics\` sets a whole line of text at once: click a glyph to change its side bearings, or the gap between two glyphs to kern that pair.
- Kerning groups let one value serve glyphs of the same shape, such as O, C, G and Q.
- \`Metrics > Set width\` and the bulk metric tools change many glyphs together.`,
  },
  {
    id: "features",
    title: "Features, accents and ligatures",
    body: `OpenType features choose and place glyphs as text is set.

- \`Glyph > Build accented glyphs\` makes accented letters from a base letter and a mark, placed by anchors.
- \`View > Combinations > Anchored pairs\` shows every mark on every base that shares an anchor class, so a misplaced accent is easy to spot.
- \`View > Combinations > Ligatures\` lists each ligature with its components and its feature.
- The Features view shows the font's feature code; edit it there. \`Font info > Lookups\` lists the lookups it makes.`,
  },
  {
    id: "color",
    title: "Colour fonts",
    body: `A glyph can have colour layers, each filled with a colour from a palette.

- The Colors panel adds layers and picks colours. Palettes belong to the font, so a change applies to every glyph that uses the colour.
- \`View > Colour glyphs\` shows the colours in the grid and the editor.
- Export writes COLR/CPAL tables. Gradients need COLR version 1; an SVG table can be added for apps that read only SVG colour fonts.`,
  },
  {
    id: "checking",
    title: "Checking and exporting",
    body: `Before you export, check the font.

- \`Validation\` (Element > Find problems) lists problems for each glyph. Many have a Fix button; the rest open the glyph.
- \`View > Show\` in the editor marks problems on the canvas, such as open contours or points off the extremes.
- Export checks the font again and tells you what it changed or could not write.
- \`Window > Warnings\` shows what the engine reported while it worked. When an export or a command behaves oddly, look there first.`,
  },
  {
    id: "autosave",
    title: "Autosave and recovery",
    body: `Every few minutes the app keeps a copy of each unsaved font in its own folder. It never writes over your file.

- If the app closes unexpectedly, the next start offers the copies back. Choose **Later** to keep them for another time.
- A copy goes away once you save the font or close it on purpose.
- Change how often copies are made in \`Edit > Preferences > General\`.`,
  },
  {
    id: "ai",
    title: "AI designer and AI apps",
    body: `The AI designer (Window > AI designer) works on the open font with the same commands you use, so every change it makes can be undone.

- It needs your Anthropic API key, which you enter in the AI panel. The key is kept in your system's keychain.
- \`Window > AI apps (MCP)\` connects other AI apps, such as Claude Desktop, to the open font. Their changes appear here as they happen.`,
  },
  {
    id: "preferences",
    title: "Preferences and shortcuts",
    body: `\`Edit > Preferences\` (Ctrl+,) gathers the app's settings in one place: appearance, autosave, editor aids, the glyph grid and keyboard shortcuts.

- Changes apply at once and are kept the next time you open the app.
- **Shortcuts**: click an action's key, then press the new key. Backspace leaves it without a key, and Default brings back the original.
- \`Help > Keyboard shortcuts\` (Ctrl+/) lists every key. \`Help > Command palette\` (Ctrl+K) runs any command by name.`,
  },
];

export type GuideBlock = { kind: "p"; text: string } | { kind: "h"; text: string } | { kind: "ul"; items: string[] };

/** Split a topic's text into paragraphs, subheadings and lists. */
export function parseGuide(body: string): GuideBlock[] {
  const out: GuideBlock[] = [];
  for (const chunk of body.split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    let list: string[] | null = null;
    for (const line of lines) {
      if (line.startsWith("### ")) {
        list = null;
        out.push({ kind: "h", text: line.slice(4) });
      } else if (line.startsWith("- ")) {
        if (!list) out.push({ kind: "ul", items: (list = []) });
        list.push(line.slice(2));
      } else {
        list = null;
        out.push({ kind: "p", text: line });
      }
    }
  }
  return out;
}

export type GuideSpan = { kind: "text" | "bold" | "key"; text: string };

/** **bold** and `key` inside a line. */
export function parseSpans(line: string): GuideSpan[] {
  const out: GuideSpan[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let at = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > at) out.push({ kind: "text", text: line.slice(at, m.index) });
    out.push(m[1] != null ? { kind: "bold", text: m[1] } : { kind: "key", text: m[2] });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ kind: "text", text: line.slice(at) });
  return out;
}

/** Topics whose title or text contain every word of the query. */
export function searchGuide(query: string, topics: GuideTopic[] = GUIDE): GuideTopic[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return topics;
  return topics.filter((t) => {
    const hay = `${t.title}\n${t.body}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
