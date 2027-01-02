# Glyph editor tools and shortcuts

The glyph editor follows the tools and shortcuts of mainstream vector illustration apps, so people who
draw in Adobe Illustrator feel at home, and adds what a font editor needs (metrics, extrema, contour
direction). Illustrator, FontLab, VectorCraft and VectorScribe are references for *behavior* only:
everything here is written from scratch, and no code, icons or branded names are taken from them.

Shortcuts live in a keymap (`app/src/editor/keymap.ts`). The default preset is **Illustrator**; a
user's own bindings override it and are kept in local storage under `bilic.keymap`.

## Tools

The tool rail left of the canvas shows the tools in one column or two (the toggle at its top; the choice is kept).
When one column does not fit the editor's height, the rail shows two columns by itself and goes back when there is room again, so it never scrolls.
In one column every tool has its own button. In two columns the slots run on two to a row without separators, and related tools share a slot: Pen with Add, Delete and
Anchor Point; Pencil with Smooth and Point Reduce; Rectangle with Ellipse; Eraser with Scissors and Knife; Rotate with
Reflect. A slot shows the last tool used from it and has a small mark in its corner; press and hold it, right-click it
or press the right arrow key for a flyout with all of them and their keys. A tool's key also brings it up in its slot.

| Tool | Key | Behavior | Milestone |
|---|---|---|---|
| Selection | `V` | Switching to it picks the whole contours of the points picked with Direct Selection, so their box shows at once. Drag a box handle to resize; just outside a corner the cursor turns into a curved arrow round that corner, and dragging there rotates (Shift: 45° steps). Click a contour (its outline or its inside) to select the whole contour, with the counters inside it (an O moves whole; click a counter's outline to take just the counter); Shift adds or removes; drag to move; Alt+drag duplicates; a marquee selects every contour it touches. | M8 ✅ |
| Direct Selection | `A` | Select and move points and handles; a handle drags on its own even when the whole contour is picked; Shift adds; double-click an anchor makes it smooth; Alt+drag a handle breaks a smooth point. | M8 ✅ |
| Pen | `P` | Click for corners, drag for curves, click the first point to close (keep the button down and drag to round that point; Alt rounds only the closing side). Click the last point to make it a corner so the next segment is straight; drag out of it for a new outgoing handle alone. Shift keeps lines and handles at 45° steps (the preview follows). Alt while dragging breaks the handle so only the outgoing side moves. Hold Ctrl to move points with Direct Selection without leaving the pen. The cursor's badge shows what a click does: × new path, / carry on an open path, ○ close, ^ corner. | M2, M8 ✅, M13 |
| Rectangle | `M` | Drag a rectangle. Shift makes a square, Alt draws from the center. Clockwise, like every outer contour. | M8 ✅ |
| Ellipse | `L` | Drag an ellipse. Shift makes a circle, Alt draws from the center. On-curve points sit on the extrema. | M8 ✅ |
| Hand | `H` | Drag to pan. Holding `Space` gives the hand in any tool. | M8 ✅ |
| Zoom | `Z` | Click to zoom in, Alt+click to zoom out. | M8 ✅ |
| Add Anchor | `+` | Click a segment to add a point without changing its shape. | M8 ✅ |
| Delete Anchor | `-` | Click a point to remove it; the curve is refitted to keep its shape. | M8 ✅ |
| Anchor Point | `Shift+C` | Click to make a point a corner, drag to pull smooth handles out, drag a handle to move it alone. | M8 ✅ |
| Free Transform | `E` | Box with handles: drag a handle to scale, just outside a corner to rotate, Ctrl+edge to skew, inside to move. Shift keeps proportions, Alt works from the center. | M8 ✅ |
| Rotate / Reflect / Scale | `R` / `O` / `S` | Drag to transform around a reference point (at first the selection's center). Click without dragging to put the point elsewhere, or drag its marker; it snaps to the anchors and to the corners, edge middles and center of the selection box. Alt+click puts the point there and opens a dialog for exact values: the angle (Rotate), the axis (Reflect: horizontal, vertical or an angle) or the percentage (Scale: uniform or one per direction); Copy transforms a copy and leaves the original. Shift snaps to 45° or keeps proportions. Exact values are in the Transform panel. | M8 ✅ |
| Rotate or reflect a copy | Alt+drag (Shift+Alt+drag snaps to 45°) | With Rotate or Reflect, hold Alt while dragging: copies of the selection turn or mirror and the originals stay. Alt can be held from the start or pressed during the drag. It also works for the rotate corners of Free Transform and the Selection tool's bounding box. The copies are selected afterwards, and Repeat transform (Ctrl+D) makes another copy with the same step. Alt+click without dragging still opens the exact-values dialog. | 0.13.x |
| Knife | `C` | Drag across shapes to cut them into closed pieces; Alt for a straight cut, Alt+Shift snaps to 45°. Closed shapes only: an open path (drawn as a line, unfilled) is left alone with a note. | M9 ✅ |
| Scissors | `K` | Click a path to cut it there: on a segment a point is added first, so the shape keeps its form. A closed shape opens (and stays a shape, not a stroke); an open path splits in two. | M13 ✅ |
| Eraser | `Shift+E` | Drag over a shape to erase that part; `[` and `]` change the brush size, Shift for a straight line. Closed shapes only, as with the Knife. | M9 ✅ |
| Point Reduce Brush | `Shift+B` | Brush over points to remove the ones the shape doesn't need, with a live preview. The curves are refitted to the original outline within the Tolerance set in the bar above the canvas (font units); corners, extrema and open ends stay. `[` and `]` change the brush size. | M9 ✅ |
| Smooth | (none) | Brush along a path to even out its curves: bumps and small corners round off and spare points go, with a live preview. Smoothness in the bar (font units) sets how much; the anchors on either side of the brushed part stay, and the curve joins them along their own direction. Brush again for more; `[` and `]` change the brush size. | M13 ✅ |
| Width | `Shift+W` | Drag across an open path to set the stroke width at that point; between width points the width changes smoothly. Alt+click a width point to remove it. See *Stroke on open paths*. | M13 ✅ |
| Measure | `I` | Drag to read distance, angle, dx and dy. Every crossing with the outline is marked and the length between crossings is shown, so a line across a stem reads its thickness. Shift snaps to 45°; the measurement stays until the next one, Esc or another tool. | M9 ✅ |
| Pencil | `N` | Draw freehand; the stroke becomes clean curves with points on the extremes and sharp turns kept as corners. End near the start to close the shape. Start or end on an end of an open path to carry it on; ending on its other end closes it, ending on another open path joins the two. Smoothing (top bar, in screen pixels) sets how closely the curves follow the stroke. | M10 ✅, continue M12 |
| Brush | `B` | Paint a filled shape: the stroke is smoothed like a pencil stroke and outlined at the brush Size (font units) with round ends. Shapes it overlaps join it; hold Alt as you let go to keep it apart. `[` and `]` step the size. | M10 ✅ |
| Shape Builder | `Shift+M` | Overlapping shapes split into the areas they form; the area under the pointer is highlighted. Drag across areas to join them into one shape; hold Alt to delete them instead. The rest of each shape stays. Works on the selected shapes, or on all closed shapes when nothing is selected; counters stay with their shape. | M10 ✅ |
| Offset path | Path menu, side panel | Grow the selected shapes (all when none is selected) by Distance in font units, or shrink them with a negative Distance; counters move the other way. Corners: Round, Miter or Bevel. | M10 ✅ |
| Outline stroke | Path menu, side panel | Turn paths into filled outlines Distance wide: an open path becomes a band with round ends, a closed one a ring. | M10 ✅ |
| Tunni lines | View menu | On every curve segment, a dashed line joins the two handle tips; drag its small square grip with a selection tool to lengthen or shorten both handles together, at equal tension. | M11 ✅ |
| Curvature comb | View menu | Teeth drawn outward from every curve, as long as its curvature, with their tips joined; a jump in the comb shows a seam that Harmonize can smooth. Comb (top bar) sets the height. | M11 ✅ |
| Glyph preview | `` ` `` (View menu, or the Preview button beside the zoom buttons) | The glyph drawn solid, as it sets in text: no points, handles, boxes or other editing marks, metric lines faint. Press again to go back. Ctrl+Y stays redo. | M13 ✅ |
| New shapes: Fill / Stroke | `Shift+X` (editor bar) | Fill: closed shapes you draw are filled outlines. Stroke: closed shapes drawn from now on (Pen, Rectangle, Ellipse) are stroke skeletons, drawn dashed and stroked with the bar's Stroke settings like open paths, so a monoline O can be one closed path. Shift+X with closed contours picked swaps them between outline and skeleton; with none picked it switches the mode. Expand turns skeletons into outlines; skeletons not expanded are left out of exported fonts, with a warning. The mark is kept in the font file. | M13 ✅ |
| Balance handles | Path menu | Give both handles of each curve segment touched by the selection the same tension (how far each reaches toward the point where the handle lines meet). | M11 ✅ |
| Harmonize | Path menu | Slide each selected smooth point along its handles until the curvature is the same on both sides, for a seamless join. The handles stay where they are. | M11 ✅ |
| Round corners | Side panel, Corners | Round the selected corner points: the corner is cut Size font units along each side and replaced by an arc tangent to both, at any angle; a curved side is split. Smooth points stay. | M11 ✅ |
| Ink trap | Side panel, Corners | Cut a notch into the selected inner corners (where the outline turns into the shape): open Size along each side, Depth into the shape. Outer corners are skipped. | M11 ✅ |
| Live ink trap | Side panel, Corners | An ink trap stays editable: pick any of its three points and Size and Depth show its values; change either and the trap is cut again at once (one undo step, "Change ink trap"). Ink trap with traps and plain corners picked re-cuts the traps and cuts the corners. Kept in the font file; moving the deep point off makes it an ordinary point. Ink traps cut before this change are not live. | ✅ |
| Components | Side panel, Components | Add another glyph as a component by name; an accent with a mark anchor attaches to the matching base anchor (e.g. top). Click or drag a component on the canvas to select and move it, set X/Y exactly, Delete removes it, Decompose turns it into editable contours. W%, H% and Rotate scale and turn it around its centre (a flip shows as a negative scale), the flip buttons mirror it in place, Reset scale and angle undoes them. | M11 ✅, transform M12 |
| Anchors | Side panel, Anchors | Add base anchors (on letters) or mark anchors (on accents); drag them on the canvas or set X/Y. Each name gets a class in a mark-to-base lookup, so marks position in the exported font too. | M11 ✅ |
| Background image | Side panel, Background image | Place a PNG, JPEG, GIF, WebP, BMP or SVG behind the glyph to draw over; it fills the height from descender to ascender, and X, Y, H and opacity adjust it. Saved with the glyph as a link to the file (also relative to the font's folder) plus its place and size, not the image itself; Find missing image relinks a moved file. | M11 ✅, saved M12 |
| Auto-trace | Side panel, Background image | Trace the image's dark areas (darker than Threshold) into outlines: curves with points on corners and extremes, counters wound the other way, specks dropped. One undo step. | M11 ✅ |

## Commands

| Command | Key | Milestone |
|---|---|---|
| Select all | `Ctrl+A` | M2 ✅ |
| Deselect (Edit → Select) | `Ctrl+Shift+A` | M13 ✅ |
| Next / previous glyph (View), in the same tab | `]` / `[` (except with brush tools, where they change the size), `Ctrl+]` / `Ctrl+[` | M13 ✅ |
| Copy, cut, paste. The clipboard holds SVG, so shapes go between glyphs (same position) and to and from Illustrator, VectorCraft and other vector apps (pasted artwork lands on the baseline at x 0; 1 SVG unit = 1 font unit). In Illustrator, turn on SVG code in the clipboard preferences | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | M9 ✅ |
| Delete selection: a selected anchor goes with both segments beside it, so a closed path opens there and an open one splits or gets shorter (a path selected whole goes; the Delete Anchor tool `-` removes a point and keeps the path closed) | `Delete`, `Backspace` | M2 ✅ |
| Nudge 1 unit / 10 units | arrows / Shift+arrows | M2 ✅ |
| Zoom in / out | `Ctrl+=` / `Ctrl+-` | M8 ✅ |
| Fit glyph | `Ctrl+0` | M2 ✅ |
| Advance width: drag the small diamond under the foot of the right-hand line with the selection tools (the pointer shows ↔). The line itself can't be grabbed, so clicks near the right of a glyph don't move it; Advance in the editor bar and the Metrics panel set it exactly | canvas | M2, handle M13 |
| Actual size (1 unit = 1 pixel) | `Ctrl+1` | M8 ✅ |
| Join two end points | `Ctrl+J` | M8 ✅ |
| Average points (both; Point › Average points also has one row or one column) | `Ctrl+Alt+J` | M13 ✅ |
| Repeat transform: the last move, rotate, scale or reflect again; after an Alt-drag copy it copies again (step and repeat) | `Ctrl+D` (in the glyph editor) | M13 ✅ |
| Transform panel: X, Y, W, H, rotate, flip | panel | M8 ✅ |
| Point panel (one point selected): exact X and Y, Corner or Smooth. An on-curve point takes its handles along; a handle keeps a smooth point smooth | panel | M9 ✅ |
| Group / Ungroup, as in Illustrator: the picked shapes become one group (groups among them are merged); a click with the Selection tool picks the whole group, and a box picks every group it touches. Double-click a group to isolate it (the rest fades, a bar at the top names it) and pick its shapes one by one; Esc, Exit or a double-click outside leaves. A copied group (Alt+drag, Copy/Paste, Repeat transform) is a new group. Groups are kept in the font file and the project, not in exported fonts (Element menu, right-click) | `Ctrl+G` / `Ctrl+Shift+G` | M21.1 ✅ |
| Objects panel, as Illustrator's Layers panel: the glyph's groups and shapes, front first, each with a small picture (a shape and its counters are one object). Click a row to select (Shift adds); double-click a name to rename (a group's name, or the shape's contour name; empty takes a shape's name away); drag a row up or down to change the stacking order (the front one is what Minus Front cuts with). A group opens with its arrow to list its shapes; clicking one isolates the group with that shape picked | Objects panel | M21.2 ✅ |
| Hide and lock, as in Illustrator: the eye and the lock on an Objects panel row (shown on hover, or when set), or Element, Hide selection / Lock selection. A hidden shape isn't drawn or picked but is still exported (the Export dialog names the glyphs that have some); a locked one is drawn but can't be picked or changed. Show all and Unlock all bring everything back. Both are kept in the font file and the project | `Ctrl+3` / `Ctrl+2`; `Ctrl+Alt+3` / `Ctrl+Alt+2` | M21.3 ✅ |
| User guide topic "Coming from Illustrator" (F1): fill, holes with Reverse direction, Pathfinder on objects, groups and isolation, the Objects panel, hide and lock, the shared tool keys, and what a font does differently | F1 | M21.5 ✅ |
| Pathfinder: Unite, Minus Front, Intersect, Exclude. As in Illustrator they work on objects: a group is one object, and a shape with its counters is one (an O keeps its hole). Minus Front cuts with the front object (the top row of the Objects panel). Used on the shapes of one group in isolation mode, the result stays in that group. Align and Distribute move groups and shapes with counters as one object too | panel | M8 ✅, objects M21.4 ✅ |
| Fill as in Illustrator: every shape that lies inside no other fills, whichever way it was drawn, and overlapping shapes both fill. A shape inside another keeps its direction relative to it: drawn the other way it is a hole (the counter of an O), the same way it stays filled (a shape laid over another, a crossbar over an A). New shapes (Rectangle, Ellipse, Pen, Pencil, a path closed with Join) are drawn clockwise, so laid over a shape they add to it; a shape that was drawn the other way (in an older version, or imported) is turned clockwise with what is inside it the next time the glyph is edited, so moving it into another shape never makes it a hole. To make a hole, use Minus Front, Reverse (Path panel) on the inner shape, or Correct direction, which turns every shape inside another into a hole like Illustrator's Make Compound Path. The editor, Pathfinder and export all follow this | — | 0.13.x |
| Align left, center, right, top, middle, bottom; Distribute horizontally and vertically (even gaps, three or more objects). Whole contours move as one object, other selected points on their own; a single object aligns to the advance width and the baseline to cap height | panel | M9 ✅ |
| Remove overlap, Add extrema, Simplify, Correct direction, Reverse, Round | Path menu | M8 ✅ |
| Guides: drag out of the top ruler (horizontal) or the left ruler (vertical); hold Alt as you let go for a font guide (dashed, in every glyph). Drag a guide with the selection tools to move it, back onto a ruler to delete it | rulers | M9 ✅ |
| Snapping: dragged points, handles, pen clicks and new shapes snap within 6 px to guides, metric lines, sidebearings and the other points; a dotted line shows what was hit. Moving whole shapes, the left, middle and right and the bottom, middle and top of the selection's box also meet guides, metric lines and sidebearings, not only the point you grabbed | `Ctrl+U` (View menu) | M9 ✅ |
| Snap to grid: points, handles, pen clicks and new shapes land on a grid (spacing in font units, the Grid field in the top bar, default 10); guides, metrics and points still win when they are within reach | `Ctrl+'` (View menu) | M12 ✅ |
| Snapping to the outline, as with Illustrator's smart guides: the point lands on an anchor (within 8 px), where two paths cross (7 px), a segment's middle (6 px) or anywhere on a path edge (5 px), taken in that order and ahead of the guide and metric snaps; a mark and its name (anchor, intersection, midpoint, path) show what was hit. What is being dragged is left out. The Pen shows the mark before it clicks | `Ctrl+U` (View menu) | M20 ✅ |
| Move at 45°: Shift while dragging points keeps the move horizontal, vertical or diagonal | `Shift` + drag | M12 ✅ |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Shift+Z` | M2 ✅ |
| Go to glyph (View): type a glyph name, the character itself (é) or a code point (`U+00E9`, `uni00E9`, `0xE9`); arrows pick from the names that match, Enter opens the glyph in the editor, or selects it in the grid from the font window | `Ctrl+Alt+G` | M17 ✅ |
| Revert to saved (File): reads the font again from the file it was last saved to or opened from, throwing away the changes since (asks first when there are any). One undo step: Undo brings the changes back | menu | M17 ✅ |
| Revert glyph (File): the glyph being edited, or the glyphs selected in the grid, back as they are in the saved file: outlines on every layer, width, components, anchors, comment and mark colour. Glyphs the file does not have are left as they are. One undo step | menu | M17 ✅ |
| Name point / Name contour (Path): a one-word name for the one selected point, or for the contour the selected points are on. Point names show beside the point wherever its points show; a contour's name shows by its first point. Kept in .sfd and .bfp files; empty takes the name away | menu | M17 ✅ |
| Find / replace shapes (Edit): find the contours picked in the editor, or a glyph's whole outline, in every glyph (or only the selected ones), anywhere in the glyph, from any start point and either direction; Mirrored, Rotated and Scaled also match turned copies, Tolerance (font units, default 1) how far a point may be off. Find selects the glyphs that have it in the grid; Replace all swaps it for another glyph's outline, placed the way it sits next to the shape in their glyphs, or deletes it. Outlines only, not components. One undo step | menu | M17 ✅ |
| Replace with reference (Edit): wherever another glyph holds an outline copy of the glyph being edited, the selected glyphs, or any glyph, the copy becomes a component of it; the glyph's other contours stay. One undo step | menu | M17 ✅ |
| Select glyphs (Edit → Select, in the glyph grid): All glyphs, Deselect, Invert; By mark color (a colour, any colour, no colour); By name… (wildcards: * any run, ? one character, [abc] one of; several patterns with spaces; optionally only among the selected glyphs); Glyphs with something to draw, Empty glyphs, Changed glyphs (since the font was opened or saved; autosave does not count), Only outlines, Only components, Outlines and components, Outlines without hints. The grid scrolls to the first one; if none match, a message says so and the selection stays | menu | M17 ✅ |
| Next / Previous defined glyph (View): like Next / Previous glyph, skipping empty glyphs | menu | M17 ✅ |
| Former glyph (View): back to the glyph shown before (the one open in the editor, or the one selected alone in the grid); the menu names it | menu | M17 ✅ |
| Rename many (Glyph): the selected glyphs get text added before or after their names, or part of the name replaced (a → a.sc); the dialog shows the new names and stops clashes before anything changes; optionally their Unicode values are detached. Components, kerning, OpenType features, colour layers and metrics keys follow. One undo step | menu | M17 ✅ |
| Name by Unicode (Glyph): standard names (a, aacute, uni0259 where there is none) or uniXXXX names for the selected glyphs, or every glyph; unencoded glyphs named after them (a.ss01, f_i) follow. One undo step | menu | M17 ✅ |
| Detach Unicode (Glyph): the selected glyphs lose their Unicode values and keep their names and outlines. One undo step | menu | M17 ✅ |
| Font info, stage 2 (Element → Font info, Ctrl+Shift+F): Unicode ranges and code pages (from the font's characters, or chosen here and written into the exported OTF/TTF/WOFF), Grid fitting (the TrueType gasp table, per size), Optical size (the size feature: design size, range and style names), Style set names (ss01–ss20 per language), Mark classes, WOFF version and metadata, PostScript unique ID and XUID. Saved with the dialog as one undo step | menu | M17 ✅ |
| Font info → Layers: add a foreground or background layer to every glyph, or remove one (Fore and Back stay); each is one undo step, and Undo brings back what the glyphs held on a removed layer | menu | M17 ✅ |
| Font info → Lookups: the font's OpenType lookups with their features; Remove takes one out at once (one undo step). Mark filtering sets are not offered: this FontForge build has no way to set them | menu | M17 ✅ |
| Merge fonts (Element): glyphs of another open font come into this one, either only those it lacks or all (replacing the same names), with their kerning if you like. Components bring their base glyphs, a different units per em is scaled, and a Unicode value this font already uses is left off. One undo step | menu | M19 ✅ |
| Compare fonts (Element): this font against another open font: font info that differs, glyphs only in one of them, glyphs whose outline or width differ (points may differ by a tolerance you set) and kerning pairs that differ. Click a glyph to open it, or Select in grid | menu | M19 ✅ |
| Interpolate fonts (Element): a new unsaved font between two fonts with the same units per em (0–100%), or beyond them (−100% to 200%): outlines, widths, kerning and weight class mixed. Glyphs that do not match in both fonts come from this font as they are | menu | M19 ✅ |
| Import outlines (File): SVG, EPS or PS files into many glyphs at once, each into the glyph its file name names: a glyph name (A.svg, f_i.svg), a character (é.svg) or a Unicode value (uni00E9.svg, U+00E9.svg). The list shows where each file goes before importing; choose the layer, whether the outline is replaced or added to, and whether missing glyphs are created. The artboard is the em, its top at the ascent. PDF cannot be read by the FontForge in the app. One undo step | menu | M19 ✅ |
| Merge feature info (File): a .fea file, or the kerning pairs of an .afm, .tfm, .ofm or .pfm file, added to the font's lookups. A .fea file with errors changes nothing and lists them. One undo step | menu | M19 ✅ |
| Insert font (CID): a font file becomes a new subfont of a CID-keyed font, its glyphs numbered after the last CID, with their outlines, widths and components (scaled to the font's em; names another subfont has get .2). Its features are not brought. Undo takes the subfont out | menu | M19 ✅ |
| Convert by CMap (CID): an ordinary font becomes CID-keyed in the order of a Unicode CMap file (such as UniJIS-UTF32-H from Adobe's cmap-resources): each glyph takes the CID its Unicode value maps to, and the font takes the CMap's character collection. Glyphs the CMap doesn't map are kept after the last CID. The dialog shows how the glyphs go before anything changes. One undo step | menu | M20 ✅ |
| Flatten by CMap (CID): a CID-keyed font becomes an ordinary one, and each glyph gets the Unicode values a Unicode CMap maps to its CID (the first as its code, others as alternates); glyphs it doesn't map keep what they had. A CMap for another collection or a vertical (-V) one is pointed out. The engine reads and checks the CMap file itself, so a broken one is refused with a message. One undo step | menu | M20 ✅ |
| Save all (File): saves every open font with unsaved changes; a font never saved asks where to save it. The message names the fonts saved | menu | M19 ✅ |
| Export collection (.ttc) (File): two or more open fonts into one TrueType collection file, in the order listed; glyphs that are the same in every font can be shared. CID-keyed fonts, fonts with no glyphs and fonts with the same PostScript name are refused. Export options such as hinting and extra tables are not applied | menu | M19 ✅ |
| Proof / Print (File): a PDF proof of the font: your own text at one or more sizes (drawn from the outlines, with kerning; characters the font lacks are shown as light boxes and listed), a glyph chart, or a waterfall of sizes, on A4, Letter, A5 or Legal. Save PDF writes the file; Print opens it in your PDF viewer to print from there | Ctrl+P | M19 ✅ |
| Non-linear transform (Element > Transformations): every point of the selected glyphs moves by x and y formulas (+ − * / ^, brackets, sin cos tan log exp sqrt abs floor ceil rint), with Slant, Wave, Narrow top and Arch to start from and a before/after preview. Curves are refitted; components become outlines (undo brings them back). A formula that can't be read, or that gives no number or flattens a glyph, changes nothing. One undo step | menu | M19 ✅ |
| Perspective (Element > Transformations): the selected glyphs tilt back and turn as seen from a viewer at a distance (nearer is stronger), around each glyph's centre or its middle on the baseline, with a before/after preview. Components become outlines. One undo step | menu | M19 ✅ |
| Insert text outlines (Element): text set in an installed font or another open font becomes outlines in the glyph: size, tracking, start and baseline, the font's kerning, line breaks; add to the outline or replace it, and keep the width or fit it to the text. Characters the font lacks are left out and listed. One undo step | menu | M19 ✅ |
| Extrema (View > Show): points at an extremum get a teal ring; where a curve turns level or upright with no point there, an orange diamond shows where one belongs | menu | M19 ✅ |
| Inflections (View > Show): a violet cross where a curve changes the way it bends (cubic curves; quadratic ones cannot) | menu | M19 ✅ |
| Almost level lines and handles (View > Show): lines and curve handles that lean up to 3° off horizontal or vertical are marked orange | menu | M19 ✅ |
| Point numbers (View > Show): every point numbered through the glyph, contour after contour, handles included (TrueType's order); handles' numbers where their handles show | menu | M19 ✅ |
| Component names (View > Show): each component's glyph name above it | menu | M19 ✅ |
| Point info (View > Show): beside the selected point, or the one under the pointer: its position, and its handles' length and angle (for a handle, its length and angle from its point) | menu | M19 ✅ |
| Outline before dragging (View > Show, on at first): while points, handles or a transform are dragged, the outline as it was shows dashed | menu | M19 ✅ |

Ctrl+K opens the command palette: type part of a command's name to find it in any menu, or a tool's name in the glyph editor, and press Enter. Letters typed apart match the starts of words, so `rov` finds Remove overlap. Start with `>` to jump to a glyph by its character (`>á`) or with `/` by its name (`/aacute`). Ctrl+/ (or Help › Keyboard shortcuts) shows every shortcut, read from the keys in use, so it always matches.

Right-click the canvas or a glyph in the grid for a menu of what applies there. On the canvas it follows the selection: with points selected it offers cut/copy, point and contour commands, Pathfinder and transformations; with nothing selected, paste, select and whole-glyph clean-ups. In the grid, a right-click on a glyph outside the selection selects it, then offers rename, duplicate, delete, copy/paste, mark color and accented glyphs. The entries, and their shortcuts, are the menu bar's own.

Each glyph you open gets a tab above the editor; the tabs stay when you go back to the font window (Esc or the back arrow), so you can jump between glyphs. A new tab opens right of the active one. Ctrl+W, the × on a tab or a middle click closes it, and the next tab opens; with no tab left you are back in the font window. `[` and `]` show the glyph before or after in the active tab instead of opening more tabs. In the font window with no glyph open, Ctrl+W closes the font.

## Project files (.bfp)

**File > Save as** offers a **BilicFont project** (.bfp) first: one file holding the whole font as FontForge source plus the project's own settings, easy to share or back up. A font already kept as .sfd is offered .sfd first, and either can be picked. Open reads .bfp along with every other format; Save and autosave write back to the file the font came from. A .bfp made by an unrelated program is refused, as is one from a newer version of the app. Masters of a family stay .sfd files, since the .designspace lists them.

## Colors: palettes and colour layers

The **Colors** panel (beside Glyph in the dock, or Window > Colors) holds the font's **palettes** and the **colour layers** of the selected glyph.

- **Palettes.** A palette is a row of colours, each with its opacity. Click a swatch to change it (the picker applies when it closes) or remove it; **+** adds a colour. A font can have several palettes, say light and dark: the copy button makes a new palette from the one shown, and every palette has the same colours in number. A colour a layer uses cannot be removed; removing another one keeps every layer on its colour.
- **Layers.** A colour glyph is a stack of layers, listed top first. Each layer is a glyph of its own (A.color0, A.color1, …) painted with one palette colour, or with the text colour; every drawing tool works on it. **Layer from outline** starts a layer with a copy of the glyph's outline, **Empty layer** with nothing; either opens the new layer in the editor. The arrows reorder the stack, the bin removes a layer and its glyph. Click a layer's name to edit it.
- While a layer, or the colour glyph itself, is open in the editor, the other layers of its stack show behind the outline in their colours (the first palette), faint while drawing and solid in Preview.
- **Colour display.** A colour glyph shows in colour everywhere glyphs are drawn: the glyph grid, the text preview under the editor, the Metrics view and the Preview view, and the editor's Preview mode, which draws every layer in order with the open layer among them. The palette chosen in the Colors panel is the one they use. **View > Colour glyphs** switches between **In colour** and the plain outlines and picks the palette. In the grid a layer glyph's tooltip names its colour glyph.
- **Colour export.** Exporting to OTF, TTF, WOFF or WOFF2 adds the colour tables: CPAL with every palette, and COLR version 0 with each colour glyph's layers in order (a layer with no colour takes the text colour). The colour glyph keeps its own outline, which apps without colour show instead. The export dialog says how many colour glyphs and palettes went in. UFO and SVG exports carry no colour.
- **Gradients.** A layer's colour list also offers **Linear** and **Radial**. A new gradient runs across the layer's outline, bottom to top or from its centre out, from the layer's colour to the next palette colour. Its editor (under the layer list; click a gradient layer's swatch to show it) sets each stop's colour (Text or a palette colour) and place in per cent, adds or removes stops (2 to 16), and sets where the gradient runs: start and end for linear, centre and radius for radial, in font units. Switching between linear and radial keeps the stretch it covers. Gradients show in the grid, the text lines and the editor like flat colours.
- **Colour formats on export.** When the font has colour glyphs, the export dialog asks how they go in: **automatic** (COLR version 1 when a layer has a gradient, else version 0), **COLR version 1** (gradients), **COLR version 0** (flat colours, widest support; each gradient keeps its first colour, with a warning), or **No COLR**. **Also add SVG glyphs** adds an SVG-in-OpenType table built from the same layers, for apps that read SVG fonts; it keeps the first palette only.
- **AI and MCP.** The AI designer and MCP clients can read the palettes and layers (`color_info`) and make colour glyphs with every colour command (palettes, layers, layer colours, gradients); a layer is a glyph, so the usual glyph tools draw it. The skill guide `skill://color-fonts` covers fallback, contrast and formats, and the MCP prompt **color_glyphs** walks through a colour design. The AI's proof images show outlines only, so it checks colours with `color_info`.
- Palettes and layers are saved with the font, in .bfp and .sfd alike, and every change can be undone. The glyph itself stays as it is: it is the plain outline shown where colour is not supported.

## Start page and recent fonts

With no font open the window shows the start page: **New font** (Ctrl+N), **Open font…** (Ctrl+O), and **Recent**, the last eight fonts opened, saved with Save as, or opened as a .designspace family. Click one to open it; the × at the end of its row only takes it off the list. **File > Open recent** lists the same fonts.

In the glyph grid, a plain click on any empty spot of the window, away from the glyph cells and the controls, clears the selection. Glyphs added to a font that had none are not selected; added to a font with glyphs, the new ones are.

## Text preview under the glyph editor

The strip under the canvas shows a line of text in the font as you edit; click a glyph in it to edit that glyph, and the arrow folds it away. Drag its top edge to make it taller or shorter: the text grows with it, and it stops before it covers the editor bar, always leaving the canvas 160 px. Double-click the edge for the default height. The height is remembered.

## Managing glyphs

The Glyph menu acts on the glyph being edited, or on the one selected in the glyph grid.

| Command | Key | What it does | Milestone |
|---|---|---|---|
| New glyph… | | A glyph with any valid name (`a.alt`, `f_i`, `uni0259`: letters, digits, `.` and `_`, not starting with a digit) and, if you like, a Unicode value typed as hex (`00E9`, `U+00E9`) or as the character itself. Leave Unicode empty for alternates and ligatures. | M13 ✅ |
| Rename… | `F2` | Components that use the glyph, kerning pairs and OpenType features follow the new name; the Unicode value stays. Name and Unicode can also be changed in the Glyph panel. | M13 ✅ |
| Duplicate | `Ctrl+D` in the grid | A copy named `name.001`, `name.002`, … with every layer, its components, anchors and width, without a Unicode value. | M13 ✅ |
| Delete | `Delete` in the grid | One undo step brings it back, kerning included. A glyph used as a component elsewhere asks first: decompose those components into outlines, then delete, or cancel. | M13 ✅ |

In the glyph grid, click a glyph to select it, Shift+click to select the run from the last clicked glyph, Ctrl+click to add or remove one, and drag across cells to select a run (with Ctrl, added to what was selected). Ctrl+A selects every glyph shown (after a search, only those), Esc clears the selection. Duplicate, Delete and mark colors act on every selected glyph, in one undo step.

| In the grid | Key | What it does | Milestone |
|---|---|---|---|
| Copy outline | `Ctrl+C` | Copies the glyph clicked last, components turned into outlines, as SVG: it pastes into other glyphs, into the glyph editor and into vector apps. | M13 ✅ |
| Paste into glyphs | `Ctrl+V` | Puts the copied shapes into every selected glyph, replacing their outlines and components. Shapes from vector apps land on the baseline at x 0. | M13 ✅ |
| Mark color | Glyph panel | Tints glyphs in the grid to keep track of work (to draw, to check, done). Saved in the .sfd file. Glyph → Clear mark color removes it. | M13 ✅ |

### Accented glyphs

Glyph → Build accented glyphs makes `Á`, `ấ`, `Ç` and other accented letters from the letter and its combining accents as components, one undo step. *Selected* builds the selected glyphs; *All empty ones* builds every accented glyph with no outline, and rebuilds those it built before (after an accent is drawn or moved). A glyph with its own outline, or made from other components, is left alone. Adding glyphs (Glyph → Add glyphs) builds the new accented glyphs straight away when the letter and accents are already drawn.

- The accent is placed by anchors: the letter's `top` (or `bottom`, …) base anchor meets the accent's `_top` mark anchor. For stacked accents (`ấ`), give the first accent a mark-to-mark anchor named `top_mkmk`; it lives in its own mark-to-mark lookup.
- Without anchors the accent is centred over the letter and clears it by 4% of the em; the report says which glyphs that was.
- `i` and `j` take `ı` and `ȷ` under top accents when the font has them; capitals take `.case` accents when the font has them.
- Accents not drawn yet are still put in; the report lists them, and building again after drawing them places them.

Engine command: `glyph.buildComposites` (M13 ✅).

A Unicode value another glyph already has asks before moving it over; the other glyph is left without one. Engine commands for AI apps and the AI designer: `glyph.create`, `glyph.rename`, `glyph.setUnicode`, `glyph.duplicate`, `glyph.delete`, `glyph.setColor`, `glyph.pasteOutline`.

### Autosave and recovery

Every 3 minutes, and as the window closes, each font with unsaved changes is copied to the app's data folder (`recovery` under the app's local data folder). Your own files are never written by autosave. A copy is deleted once you save the font or close it on purpose. If the app or the engine went down before you saved, the next start (or Restart engine) asks **Recover unsaved work?**: ticked fonts reopen as unsaved and save back to their own file, unticked ones are deleted, and Later keeps them for next time.

## Modifiers while dragging

| Key | Effect |
|---|---|
| Shift | Constrain moves to horizontal or vertical, lines and handles to 45° steps, shapes to squares and circles. |
| Alt | Selection: duplicate while dragging. Direct Selection: move one handle of a smooth point on its own. Shapes: draw from the center. |
| Space | Pan with the hand while held. |

## Mouse wheel

| Input | Effect |
|---|---|
| Scroll | Pan up and down. |
| Shift+scroll | Pan left and right. |
| Alt+scroll | Zoom in and out around the pointer. |
| Pinch (touchpad) | Zoom in and out. |

## Layout

A text strip under the glyph canvas shows a line of text in the font (default `Hamburgefonstiv`; type your own, `/name` for a glyph by name such as `/a.alt`). The glyph being edited is drawn in blue from the editor's own outline, so the strip follows every drag before anything is saved, and the glyphs after it move when its width changes. Spacing and kerning come from the engine, as in the Preview tab. Click another glyph in the strip to edit it; the chevron folds the strip. The text and whether the strip is shown are remembered (M13 ✅).

Tools sit in a vertical sidebar left of the glyph canvas. The menu bar (File, Edit, View, Tools, Path, Glyph, Window, Help) lists every command with its shortcut.

Panels sit in a dock on the right edge of the workspace, beside the canvas rather than over it. Panels are grouped as tabs (by default Transform | Align | Pathfinder, Path | Offset | Corners, Components | Anchors, Background, Glyph, Font | Metrics). Font, Metrics and Glyph are always there; the editing panels join while a glyph is open. A panel that has nothing to act on stays in place and says what to select. In the dock:

- Drag the dock's left edge to make the panels wider or narrower (220 to 520 px); double-click the edge for the default width. The width is remembered, and a smaller window or the AI panel narrows a wide dock so the canvas keeps at least 360 px. In a narrow window the editor bar wraps onto more rows instead of pushing the canvas under the panels.
- Click a tab to show that panel; the chevron folds the group; × closes the panel on show.
- Drag a tab onto another group's tabs to join that group, or between groups to make it a group of its own; a blue line or outline shows where it will land.
- Drag the empty part of a group's tab row to move the whole group up or down.
- The » button at the top collapses the dock to a strip of icons, grouped as in the dock; clicking an icon opens its group beside the strip, level with that group of icons, with the tabs to switch. Escape or a click elsewhere closes it; « brings the full dock back.
- The Window menu lists every panel (ticked when it is in the dock) to close or bring back, plus Panels as icons and Reset panels.
- With panels as icons, drag an icon up or down to reorder it, onto another group to join it, onto the thin grip at the top of a group to give it a group of its own there, or out of the dock to float it. Drag a grip to move its whole group. A plain click still opens the panel.
- Drag a tab or a whole group out of the dock over the work area and it floats there. Drag a floating group by its tab row to move it, drop a tab on its tab row to join it, or drag it back onto the dock to dock it again.
- Workspaces save the arrangement: which panels are shown, how they are grouped, folded and floating, and the icon mode. The Window menu lists them; Default, Drawing (only the drawing panels) and Compact (icons) come with the app, Save workspace… adds your own, and a saved one can be deleted while it is chosen.
- The layout is remembered between sessions. Selecting a component or anchor on the canvas brings its tab forward.

The status bar at the bottom shows, while a glyph is open: the tool and what it does, the pointer position in font units, what is selected (points with the size of their bounds, or the component or anchor), the zoom, and Snap and Grid switches (a filled dot means on; clicking them leaves the keyboard shortcuts working). Outside the editor it shows the engine state and versions only.

## Converting and rounding points

With anchor points selected, the editor bar shows **Convert** (corner, smooth) and **Corners**:

- **Convert to corner** pulls the handles into the point; a segment left without handles becomes straight.
- **Convert to smooth** gives the point handles in line with its neighbours (also in the Path menu).
- **Handles**: show or hide handles (and Tunni lines), so points are easier to pick and move. Hidden handles can't be picked either.
- Points are small flat markers of one size: corner points square, smooth points round, handles smaller and fainter, selected points blue. A picked contour shows a small arrow beside its first point, pointing the way it runs. Zoomed out, points closer than a few pixels are drawn once.
- **Anchors**: remove the selected anchor points (the shape is kept as far as possible), cut the path at the selected anchor points (each becomes two end points), or connect two selected end points (Ctrl+J).
- **Corner widget**: with Direct Selection, each selected corner point shows a small circle inside the corner. Drag it into the corner to round all selected corners; the radius shows by the pointer.
- **Live corners**: a rounded corner stays a corner. Select one of its ends and its widget shows inside the arc: drag it to change the radius, or all the way back to make the corner sharp. After a drag the corner stays selected, so you can carry on. The **Corners** field shows the radius of the selected rounded corners, and **Round** sets a new one. Rounded corners are recognized by their shape (an arc tangent to both sides), so this works on corners rounded earlier and in fonts from elsewhere; circles and ellipses drawn as such are not taken for corners.
- **Corners**: type a radius in font units and press Enter (or click Round) to round the selected corner points to that radius. All selected corners are rounded together from their sharp shape, so a symmetric shape stays symmetric. Corners that share a side get up to half of it each, and a corner next to a sharp one up to nine tenths, so a big enough radius rounds a square into a circle and a rectangle into a pill. Such a shape stays editable: its corners can still be made less round or sharp again (the point where two rounded corners meet is marked in the font file).

## Stroke on open paths

The editor bar is in zones, each a box of its own: the **glyph** (back to all glyphs, the glyph's name, the layer, and **Advance**, its width), the active tool's options, the picked points (**Convert**, **Handles**, **Anchors**, **Corners**), **Stroke**, and **New shapes** (Fill or Stroke). The layer list ends with **Copy outline to background**. The grid spacing is typed in the status bar, beside the Grid toggle.

While the glyph has open paths or stroke skeletons, Stroke mode is on, or the Pen, Pencil or Width tool is active, the editor bar shows **Stroke**:

- **Weight** (the stroke width), **Cap** (butt, round, square) and **Join** (miter, round, bevel).
- **Nib**: Round, Flat (a broad calligraphy pen: thick and thin strokes), Flat rounded (the same broad pen with round ends: the same contrast, but smooth edges, without the bumps and notches a flat pen leaves where its two corners take turns along a curve) or Oval. Flat, Flat rounded and Oval add **Angle** (degrees) and **Thickness %** (the thin stroke as a share of the width).
- **Preview** shows the stroke on every open path while you draw and edit it; the path stays editable.
- **Expand** turns the stroke into outlines: the selected open paths, or all of them when none is selected.

### Width tool (Shift+W)

Drag across an open path to set the stroke width there: on an anchor, or anywhere along the path (an anchor is added). Between width points the width changes smoothly along the path; an end without one takes the bar's stroke **Weight**. Alt+click a width point to remove it. Widths are kept in the font file (as point names), so they survive saving and undo. A path with width points is stroked with the bar's pen; **Expand** turns it into a smooth closed outline. The outline is the edge of everything the pen sweeps, so a curve much tighter than the stroke still comes out clean, both in the preview and after Expand; where the stroke closes off a gap (say between the legs of an arch) that gap becomes a counter. With a Flat, Flat rounded or Oval nib the same pen is swept along the path, scaled by the width at each point, so the thick and thin strokes stay; near each end the pen turns smoothly into the Cap's shape (a circle for Round, a square for Square, a line straight across for Butt), as wide as the pen covers there, so the cap runs into the stroke without a seam and no corner of the pen sticks out past the end.

### Metrics view

Type text to space it. Under each glyph, the first row is its left sidebearing (at the glyph's left edge), the second its right sidebearing (at its right edge), then its name. Kerning sits between two glyphs, in blue when a pair has some; a short tick marks a gap without kerning. Numbers that would run into each other are hidden at small sizes. Click a glyph, or its name or numbers, to get fields for its sidebearings; click a gap to get a field for its kerning. Double-click a glyph to draw it (M14 ✅).

| Action | Keys / mouse |
|---|---|
| Move the cursor glyph → gap → glyph | `←` `→` (after clicking the line); `Esc` clears it |
| Kerning of the gap at the cursor | `Alt+←` / `Alt+→`: −10 / +10; with `Shift`: ±1 |
| Right sidebearing of the glyph at the cursor | `Alt+←` / `Alt+→` (±10, `Shift` ±1) |
| Left sidebearing of the glyph at the cursor | `Ctrl+←` / `Ctrl+→` (±10, `Shift` ±1) |
| Change a sidebearing by dragging | Drag the glyph's left or right edge (steps of 5 units, free with `Shift`) |
| Change kerning by dragging | Drag the gap's number or tick under the text |

**Show** picks advance boxes, plain text, or kerning colors (red where kerning tightens a pair, green where it loosens it). **Spacing strings** lists ready-made strings plus your own: **Save this text** keeps the current text in the list, **Remove this text** drops it.

### Kerning panel

The **Kerning** panel (next to Font and Metrics in the dock) lists every kerning pair of the font with its value. Filter by glyph name or character: one word matches either side (`A`, `acute`), two words match left then right (`T o`). Sort by left, right or value; **±100+** keeps only large pairs. Change a value in the table, select pairs (Ctrl+click for several) and press Delete to remove them; both are one undo step. Double-click a pair to show it in the Metrics view between control glyphs (`HHAVHH`, `HHTonn`). A struck-through pair is covered by an earlier pair in the font, so its value never applies (M14 ✅).

#### Proofs and checks

Click a glyph in the Metrics view, then open **Spacing strings**: besides the built-in and saved strings it offers proofs for that glyph, between control glyphs (`HOH x HOH`, `non x non`, `010 x 010`) and next to every capital, lowercase letter, figure and punctuation mark. The **Validation** view also checks kerning and spacing: values beyond a quarter of the em, pairs that never apply because an earlier pair covers them, pairs to glyphs that were deleted, letters left out of the kerning groups, and metrics keys that no longer match (with buttons to show the pairs or groups, or to update metrics). Group kerning, exceptions and pairs are exported to OTF, TTF and WOFF2 and are tested by reading the exported font back (M14 ✅).

#### Kerning suggestions

The Kerning panel's **Suggest** tab (also **Metrics → Suggest kerning…**) measures the gap between the outlines of each pair at heights through its zone and suggests kerning where two shapes meet badly: AV, LT, To, Yo. Each side is taken as you spaced it against H (capitals) or n (lowercase), so space those first; a pair is never pulled closer than a third of the HH gap, and ascenders are kept clear of capital arms (Th). Pick the pairs to check (capitals, capital + lowercase, lowercase, figures, punctuation), the strength, and whether to suggest group pairs. Nothing changes until you tick the suggestions to keep (values can be edited) and press **Apply**, which is one undo step. Double-click a suggestion to see it in the Metrics view (M14 ✅).

#### Metrics keys

A sidebearing can follow another glyph. Click a glyph in the Metrics view and type a key in its left or right field instead of a number: `=n` takes the same side of n, `=|o` the other side of o (a right sidebearing equal to the left one of o), and `=H+10` or `=n-5` adds to it. Keys can chain (m follows n, n follows h). A keyed number is underlined; when the glyph it follows changes, the number turns orange and **Update metrics** (in the Metrics view bar and the Metrics menu) applies the keys again. An accented glyph built on a letter follows the width of that letter the same way. Typing a plain number removes the key. Keys are kept in the font file (`.sfd`), not in exported fonts (M14 ✅).

#### Spacing tools

In the **Metrics** menu, for the glyphs selected in the grid:

- **Center in width** makes both sidebearings equal and keeps the width (figures, punctuation, monospace glyphs).
- **Set width…** gives the glyphs one width (tabular figures): the outline goes in the middle, keeps the ratio of its sidebearings, or keeps its left or right sidebearing.
- **Space from controls…** spaces glyphs the way type designers start: a straight side (the stem of I, D, b, l) takes the value of H for capitals or n for lowercase, a round side (C, D, b, d) the value of O or o. Diagonal and open sides (A V T S) are left for you. The dialog shows the four values, which you can change, and what would change before you apply it. With nothing selected it works on all glyphs (M14 ✅).

#### Kerning groups

The panel's **Groups** tab keeps left and right groups: a left group is for glyphs on the left of a pair (they share a right edge, like `n h m`), a right group for glyphs on the right (they share a left edge). A group is named after its first glyph (`@O`). Type the glyph names of a group, make one from the glyphs selected in the grid, or press **Suggest**: the app proposes groups of glyphs whose edge has the same shape, and puts accented glyphs with their base letter; tick the ones you want and **Apply**. Groups are stored as a FontForge kerning class, so they are saved in the `.sfd`, exported as class kerning, and read by FontForge.

Kerning between groups shows in the pair list in bold (`@H @O`). The add row under the list takes a glyph or a `@group` on either side; a glyph with a group adds a pair for every glyph of the group. A glyph pair between two grouped glyphs is an **exception** (marked *exc*) and wins over the group value. In the Metrics view a kerning edit changes the group kerning when both glyphs are in groups (group values show in italics); tick **Exception** to write a glyph pair instead (M14 ✅).

### Masters and interpolation

A family of masters (Light, Regular, Bold, …) is set up in the **Masters** panel (**MM → Masters…**). **Start a family** makes the open font the first master, at the default of an axis (Weight, Width, Optical size, Slant); the axis has a minimum, default and maximum. **New master** copies the default master into a new `.sfd` at a place on the axes, so its outlines start compatible and only need to be drawn heavier or lighter; an open font can be added as a master too. Each master stays its own `.sfd` (FontForge keeps widths and kerning per font); the family is saved as a `.designspace` file next to them (the save button in the panel), and **MM → Open family** (or File → Open) opens it again with all its masters. Fonts of one family show their style in the tab.

**Compatibility** compares every master with the default master: missing glyphs, contours and points, contour order, start points, direction, components, anchors and kerning groups. Glyphs that do not match get an orange corner in the grid; each issue links to the glyph in that master. **Fix start points, direction and order** turns, reverses and reorders contours of the other masters to follow the default master (shapes do not change; one undo step per master). Different point counts are left to the designer.

In the glyph editor the **Master** menu in the bar opens the same glyph in another master (also **Alt+[** and **Alt+]**). The other masters are drawn dashed behind the outline, with a faint line from each point to where it sits in that master; a master drawn orange does not interpolate with this outline. **Copy outline to other masters** (in the same menu) copies the outline and width as a start.

**Preview** gets a slider per axis and a **Go to…** menu of masters and instances: the text is drawn anywhere between the masters, outlines, widths and kerning interpolated (glyphs that do not match every master are listed and drawn from the current master). **Instances** in the Masters panel are named places on the axes (Medium 500, SemiBold 600, …), saved in the `.designspace`; **Export** writes one as a static OTF, TTF or WOFF2 (M15 items 1–4 ✅).

**Variable font** in the Masters panel (also **MM → Export variable font…**) writes the whole family as one variable font: `.ttf` with TrueType outlines, or `.woff2` for the web. The axes, the masters and the named instances become the font's axes and named styles; widths and kerning (glyph pairs and groups) vary with the outlines. Every cubic curve is turned to quadratic in all masters at once, so the point counts keep matching, and outlines and counters are turned the way TrueType expects. Glyphs that do not match every master keep the default master's outline and are listed after the export. Every master must be open. The export uses fontTools (M15 item 5 ✅).

The AI designer and MCP clients can do all of this too (M15 item 6 ✅). In the AI designer, the AI works on the open font's own family: it can start a family, add masters, check and fix compatibility, copy glyphs between masters, preview between them and add instances (outline changes can be undone as usual); saving, opening and exporting files stay with you. MCP clients get every family command, the `masters-interpolation` guide and a `build_masters` prompt.
