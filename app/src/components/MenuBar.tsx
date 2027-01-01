import { useEffect, useRef, useState } from "react";
import { useDock } from "../dock/dockStore";
import { BUILTIN_WORKSPACES, PANEL_TITLES, type PanelId } from "../dock/layout";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { addGlyphs, closeFont, updateMetrics, exportFont, newFont, openFont, openFontAt, saveAll, saveFont, saveFontAs, stepHistory } from "../actions";
import { useProofDialog, useTtcDialog } from "./OutputDialogs";
import { useRecent } from "../recentFonts";
import { useApp, type FontView } from "../store";
import { useUpdater } from "../updater";
import { label, type ActionId } from "../editor/keymap";
import { GLYPH_CLEANUPS, PATH_MENU_OPS, PATHFINDER_OPS, sendEditorCommand, useEditorBus } from "../editorBus";
import { useSimplifyDialog } from "./SimplifyDialog";
import { clearBackground, useLayerTools } from "./LayerToolsDialog";
import { useBetweenFonts } from "./BetweenFontsDialog";
import { importOutlines, mergeFeatureInfo } from "./ImportOutlinesDialog";
import { glyphsCleanup } from "../contourTools";
import type { PathOp } from "../engine";
import { GLYPH_SETS } from "../glyphSets";
import { centerInWidth, useSpacingDialog } from "./SpacingDialog";
import { copyMetrics, pasteMetrics, removeKerningPairs, thirdsInWidth, useCopiedMetrics } from "../metricsClipboard";
import { pasteItems } from "../metricsBulk";
import { canonical } from "../contourTools";
import { useKernTab } from "./KerningPanel";
import { exportVariableFont } from "./MastersPanel";
import { useFontFamily } from "../family";
import { useColorInfo, useColorView } from "../colorView";
import { usePalette } from "../palette";
import { useAbout } from "../about";
import { revertFont, revertGlyphs } from "../revert";
import { openGoto } from "../goto";
import { replaceWithReference, useFindReplace } from "../findReplace";
import { detachUnicode, nameByUnicode, openMassRename } from "../massRename";
import { deselectGlyphs, formerGlyph, goToFormerGlyph, invertGlyphs, selectAllGlyphs, selectBy, SELECT_KINDS, useSelectByName } from "../selectBy";
import { useFontInfoDialog } from "./FontInfoDialog";
import { openGlyphInfo } from "./GlyphInfoDialog";
import { useGlyphsTransform } from "./GlyphsTransformDialog";
import { useDistortDialog, useInsertTextDialog } from "./DistortDialogs";
import { buildDuplicates, copiedHere, copyReference, pasteAsComponent, sameGlyphAs, some, useCopiedRefs, useDependents } from "../references";
import { useStyleDialog } from "./StyleDialog";
import { STYLES } from "../styleForm";
import { autoHint, autoInstruct, clearHints, clearHintsOf, clearInstructions, hintTargets, removeInstructionTables, toggleDontAutohint, useHintReview, useHintsDialog, useOpenHints } from "../hints";
import { useOtherTables } from "./OtherTablesDialog";
import { useVertical } from "./VerticalDialog";
import { useInstructions } from "./InstructionsDialog";
import { useGridFit } from "./GridFitDialog";
import { useHistogram } from "./HistogramDialog";
import { GRID_LABELS, GRID_LINES, useGridView } from "../gridView";
import { useCombinations } from "./CombinationsDialog";
import { useGuide } from "./GuideDialog";
import { usePrefsDialog } from "../prefs";
import { useWarnings } from "../warnings";
import { addSubfont, flattenCid, insertFont, removeSubfont, selectSubfont, useCidDialog, useCidInfo } from "../cid";
import { startByCMap } from "./CmapDialog";
import {
  buildAccented, copyGlyphsToClipboard, deleteGlyphs, duplicateGlyphs, MARK_COLORS, openAddGlyphs, openNewGlyph, openRenameGlyph, pasteClipboardIntoGlyphs,
  setMarkColor, stepGlyph,
} from "../glyphOps";

export type Item =
  | { label: string; shortcut?: string; run: () => unknown; disabled?: boolean; checked?: boolean }
  | { label: string; sub: Item[]; disabled?: boolean }
  | "sep";
/** A top-level menu; `later` marks one whose features aren't built yet: listed, greyed out, not openable. */
export type Menu = { title: string; items: Item[]; later?: string };

const FONT_VIEWS: [FontView, string][] = [
  ["glyphs", "Glyphs"],
  ["metrics", "Metrics"],
  ["preview", "Preview"],
  ["features", "Features"],
  ["validation", "Validation"],
  ["design", "Design"],
];

const opName = (op: string) => PATH_MENU_OPS.find((o) => o.op === op)!.name;

// The menus follow FontForge's layout, the font editor most type designers know: File, Edit, Point (points of the
// open glyph), Element (outlines and font-wide info), Hints, Glyph (FontForge's Encoding: the glyph set), View,
// Metrics, CID, MM, Window, Help. Menus whose features aren't built yet are listed but greyed out.
export function useMenus(): Menu[] {
  const ready = useApp((s) => s.engineStatus === "ready");
  const activeId = useApp((s) => s.activeId);
  const doc = useApp((s) => (s.activeId ? s.docs[s.activeId] : null));
  const aiPanel = useApp((s) => s.aiPanel);
  const unseenWarnings = useWarnings((s) => s.unseen);
  const recent = useRecent((s) => s.fonts);
  const editorOpen = useEditorBus((s) => s.handler !== null);
  const snap = useEditorBus((s) => s.snap);
  const dockHidden = useDock((s) => s.hidden);
  const dockIcons = useDock((s) => s.icons);
  const workspaces = useDock((s) => s.workspaces);
  const workspace = useDock((s) => s.workspace);
  const grid = useEditorBus((s) => s.grid);
  const toggleGrid = useEditorBus((s) => s.toggleGrid);
  const toggleSnap = useEditorBus((s) => s.toggleSnap);
  const handles = useEditorBus((s) => s.handles);
  const tunni = useEditorBus((s) => s.tunni);
  const toggleTunni = useEditorBus((s) => s.toggleTunni);
  const comb = useEditorBus((s) => s.comb);
  const toggleComb = useEditorBus((s) => s.toggleComb);
  const hintsOn = useEditorBus((s) => s.hints);
  const qa = useEditorBus((s) => s.qa);
  const toggleQa = useEditorBus((s) => s.toggleQa);
  const toggleHints = useEditorBus((s) => s.toggleHints);
  const cid = useCidInfo((s) => (activeId ? s.byFont[activeId] : undefined));
  const isCid = !!cid?.isCid;
  // A font opened from a CID-keyed file is CID from the start: read its state once it is shown.
  useEffect(() => {
    if (activeId && !cid) useCidInfo.getState().load(activeId);
  }, [activeId, cid]);
  const toolPreviews = useEditorBus((s) => s.toolPreviews);
  const toggleToolPreviews = useEditorBus((s) => s.toggleToolPreviews);
  const sample = useEditorBus((s) => s.sample);
  const colorOn = useColorView((s) => s.on);
  const gridLabel = useGridView((s) => s.label);
  const gridLines = useGridView((s) => s.lines);
  const colorPalette = useColorView((s) => s.palette);
  const paletteCount = useColorInfo((s) => (activeId ? s.byFont[activeId]?.palettes.length ?? 0 : 0));
  const toggleSample = useEditorBus((s) => s.toggleSample);
  const glyphPreview = useEditorBus((s) => s.preview);
  const toggleGlyphPreview = useEditorBus((s) => s.togglePreview);
  const boundingBox = useEditorBus((s) => s.boundingBox);
  const toggleBoundingBox = useEditorBus((s) => s.toggleBoundingBox);
  const canPathfind = useEditorBus((s) => s.canPathfind);
  const hasContours = useEditorBus((s) => s.hasContours);
  const selectedGlyph = useApp((s) => s.selectedGlyph);
  const selection = useApp((s) => s.selection);
  useCopiedRefs((s) => s.names);
  const copiedMetrics = useCopiedMetrics((s) => s.copied);
  const glyphTarget = doc ? (doc.editing ?? selectedGlyph) : null;
  // In the grid the Glyph menu acts on every selected glyph; in the editor on the open one.
  const targets = doc?.editing ? [doc.editing] : selection.length ? selection : glyphTarget ? [glyphTarget] : [];
  const copied = copiedHere();
  const count = targets.length > 1 ? ` ${targets.length} glyphs` : "";
  const inGrid = !!doc && !doc.editing && doc.view === "glyphs";
  const marked = !!doc?.grid?.glyphs.some((g) => g.color && targets.includes(g.name));
  const history = doc?.history;
  const hasDoc = !!doc;
  const family = useFontFamily(activeId ?? "");
  const hasGlyphs = !!doc?.grid?.glyphs.length;
  const hasSelection = useApp((s) => s.selection.length > 0);
  const openHints = useOpenHints((s) => (s.fontId === doc?.summary.id ? s.hints : null));
  const instrGlyph = doc?.editing ?? (selection.length === 1 ? selection[0] : null);
  const former = formerGlyph();
  // Hints commands act on the open glyph or the selected ones; with nothing selected, on every glyph, which the menu says.
  const hintAll = doc && !doc.editing && !selection.length ? " (all glyphs)" : "";
  const act = (id: ActionId) => () => sendEditorCommand({ kind: "action", id });
  const panel = (id: PanelId) => () => useDock.getState().reveal(id, true);
  const editing = editorOpen && hasContours;
  const pathOp = (op: PathOp, disabled = !editing): Item => ({
    label: opName(op), run: () => sendEditorCommand({ kind: "pathOp", op }), disabled,
  });
  // A clean-up on the open glyph, or in the grid on the picked glyphs (all glyphs when none is picked).
  const gridAll = inGrid && !selection.length;
  // Layer tools: the open glyph, the picked glyphs, or every glyph (undefined).
  const layerGlyphs = gridAll || !targets.length ? undefined : targets;
  const layerScope = editorOpen ? "" : !layerGlyphs ? " (all glyphs)" : layerGlyphs.length > 1 ? ` (${layerGlyphs.length} glyphs)` : ` (${layerGlyphs[0]})`;
  const cleanup = (op: PathOp): Item =>
    editorOpen || !GLYPH_CLEANUPS.includes(op)
      ? pathOp(op)
      : {
          label: `${opName(op)}${gridAll ? " (all glyphs)" : targets.length > 1 ? ` (${targets.length} glyphs)` : ""}`,
          run: () => glyphsCleanup(gridAll ? undefined : targets, op),
          disabled: !hasGlyphs || (!gridAll && !targets.length),
        };

  return [
    {
      title: "File",
      items: [
        { label: "New font", shortcut: "Ctrl+N", run: newFont, disabled: !ready },
        { label: "Open…", shortcut: "Ctrl+O", run: openFont, disabled: !ready },
        {
          label: "Open recent",
          disabled: !recent.length,
          sub: [
            ...recent.map((f): Item => ({ label: f.name, run: () => openFontAt(f.path), disabled: !ready })),
            "sep",
            { label: "Clear list", run: () => useRecent.getState().clear() },
          ],
        },
        "sep",
        ...(doc?.editing
          ? [{ label: `Close ${doc.editing}`, shortcut: "Ctrl+W", run: () => useApp.getState().closeGlyph() }]
          : []),
        { label: "Close font", shortcut: doc?.editing ? undefined : "Ctrl+W", run: () => activeId && closeFont(activeId), disabled: !hasDoc },
        "sep",
        { label: "Save", shortcut: "Ctrl+S", run: saveFont, disabled: !hasDoc },
        { label: "Save as…", shortcut: "Ctrl+Shift+S", run: saveFontAs, disabled: !hasDoc },
        { label: "Save all", run: saveAll, disabled: !hasDoc },
        { label: "Revert to saved", run: revertFont, disabled: !doc?.summary.path },
        {
          label: targets.length > 1 ? `Revert ${targets.length} glyphs` : "Revert glyph",
          run: () => revertGlyphs(),
          disabled: !doc?.summary.path || !targets.length,
        },
        "sep",
        { label: "Export font…", shortcut: "Ctrl+E", run: exportFont, disabled: !hasDoc },
        { label: "Export collection (.ttc)…", run: () => useTtcDialog.getState().open(useApp.getState().activeId), disabled: !hasDoc },
        { label: "Proof / Print…", shortcut: "Ctrl+P", run: () => useProofDialog.getState().open(useApp.getState().activeId), disabled: !hasDoc || isCid },
        "sep",
        { label: "Import outlines…", run: importOutlines, disabled: !hasDoc || isCid },
        { label: "Merge feature info…", run: mergeFeatureInfo, disabled: !hasDoc },
        "sep",
        { label: "Exit", run: () => getCurrentWindow().close() },
      ],
    },
    {
      title: "Edit",
      items: [
        {
          label: history?.undoLabel ? `Undo ${history.undoLabel}` : "Undo",
          shortcut: "Ctrl+Z",
          run: () => stepHistory(false),
          disabled: !history?.canUndo,
        },
        {
          label: history?.redoLabel ? `Redo ${history.redoLabel}` : "Redo",
          shortcut: "Ctrl+Shift+Z",
          run: () => stepHistory(true),
          disabled: !history?.canRedo,
        },
        "sep",
        { label: "Cut", shortcut: label("edit.cut"), run: act("edit.cut"), disabled: !editing },
        { label: "Copy", shortcut: label("edit.copy"), run: act("edit.copy"), disabled: !editing },
        { label: "Paste", shortcut: label("edit.paste"), run: act("edit.paste"), disabled: !editorOpen },
        "sep",
        {
          label: "Select",
          disabled: !editorOpen && !(inGrid && hasGlyphs),
          // Points and contours in the editor; glyphs in the grid.
          sub: editorOpen
            ? [
                { label: "All", shortcut: label("edit.selectAll"), run: act("edit.selectAll"), disabled: !editorOpen },
                { label: "Deselect", shortcut: label("edit.deselect"), run: act("edit.deselect"), disabled: !editorOpen },
                { label: "Invert", shortcut: label("edit.invert"), run: act("edit.invert"), disabled: !editing },
                { label: "Whole contour", shortcut: label("edit.selectContour"), run: act("edit.selectContour"), disabled: !editing },
                { label: "Open contours", shortcut: label("edit.selectOpen"), run: act("edit.selectOpen"), disabled: !editing },
              ]
            : [
                { label: "All glyphs", shortcut: "Ctrl+A", run: selectAllGlyphs },
                { label: "Deselect", shortcut: "Esc", run: deselectGlyphs, disabled: !selection.length },
                { label: "Invert", run: invertGlyphs },
                "sep",
                {
                  label: "By mark color",
                  sub: [
                    ...MARK_COLORS.map((c): Item => ({ label: c.name, run: () => selectBy("color", c.value) })),
                    "sep",
                    { label: "Any color", run: () => selectBy("color", "any") },
                    { label: "No color", run: () => selectBy("color", "none") },
                  ],
                },
                { label: "By name…", run: () => useSelectByName.getState().show(true) },
                "sep",
                ...SELECT_KINDS.map((k): Item => ({ label: k.label, run: () => selectBy(k.kind) })),
              ],
        },
        { label: "Find / replace…", run: editorOpen ? act("edit.findReplace") : () => useFindReplace.getState().show(null), disabled: !hasGlyphs },
        {
          label: targets.length > 1 ? `Replace with reference (${targets.length} glyphs)` : targets.length ? `Replace with reference (${targets[0]})` : "Replace with reference (all glyphs)",
          run: replaceWithReference,
          disabled: !hasGlyphs,
        },
        "sep",
        { label: `Copy layer to layer${layerScope}…`, run: () => useLayerTools.getState().open("copy", layerGlyphs), disabled: !hasGlyphs },
        { label: `Clear background${layerScope}`, run: () => clearBackground(layerGlyphs), disabled: !hasGlyphs },
        "sep",
        { label: "Preferences…", shortcut: "Ctrl+,", run: () => usePrefsDialog.getState().show(true) },
      ],
    },
    {
      title: "Point",
      items: [
        { label: "Convert to corner", shortcut: label("path.toCorner"), run: act("path.toCorner"), disabled: !editing },
        { label: "Convert to smooth", shortcut: label("path.toSmooth"), run: act("path.toSmooth"), disabled: !editing },
        { label: "Balance handles", shortcut: label("path.balance"), run: act("path.balance"), disabled: !editing },
        { label: "Harmonize", shortcut: label("path.harmonize"), run: act("path.harmonize"), disabled: !editing },
        { label: "HV curve", shortcut: label("path.hvCurve"), run: act("path.hvCurve"), disabled: !editing },
        { label: "Tangent", shortcut: label("path.tangent"), run: act("path.tangent"), disabled: !editing },
        { label: "Center between control points", shortcut: label("path.centerHandles"), run: act("path.centerHandles"), disabled: !editing },
        "sep",
        { label: "Make line", shortcut: label("path.makeLine"), run: act("path.makeLine"), disabled: !editing },
        { label: "Make arc", shortcut: label("path.makeArc"), run: act("path.makeArc"), disabled: !editing },
        { label: "Insert point at…", shortcut: label("path.insertPoint"), run: act("path.insertPoint"), disabled: !editing },
        "sep",
        { label: "Next point", shortcut: label("edit.nextPoint"), run: act("edit.nextPoint"), disabled: !editing },
        { label: "Previous point", shortcut: label("edit.prevPoint"), run: act("edit.prevPoint"), disabled: !editing },
        "sep",
        { label: "Make first", shortcut: label("path.makeFirst"), run: act("path.makeFirst"), disabled: !editing },
        {
          label: "Average points",
          disabled: !editing,
          sub: [
            { label: "Both", shortcut: label("path.average"), run: act("path.average"), disabled: !editing },
            { label: "Horizontal (one row)", shortcut: label("path.averageH"), run: act("path.averageH"), disabled: !editing },
            { label: "Vertical (one column)", shortcut: label("path.averageV"), run: act("path.averageV"), disabled: !editing },
          ],
        },
        "sep",
        { label: "Join", shortcut: label("path.join"), run: act("path.join"), disabled: !editing },
        { label: "Cut at selected anchors", shortcut: label("path.cutAtAnchors"), run: act("path.cutAtAnchors"), disabled: !editing },
        { label: "Remove selected anchors", shortcut: label("path.removeAnchors"), run: act("path.removeAnchors"), disabled: !editing },
        "sep",
        { label: "Name point…", run: act("path.namePoint"), disabled: !editing },
        { label: "Name contour…", run: act("path.nameContour"), disabled: !editing },
      ],
    },
    {
      title: "Element",
      items: [
        { label: "Font info…", shortcut: "Ctrl+Shift+F", run: () => useFontInfoDialog.getState().show(true), disabled: !hasDoc },
        { label: "Glyph info…", shortcut: "Ctrl+I", run: () => openGlyphInfo(), disabled: !glyphTarget },
        { label: "Other tables…", run: () => useOtherTables.getState().show(true, glyphTarget), disabled: !hasDoc },
        { label: "Find problems…", run: () => useApp.getState().setView("validation"), disabled: !hasDoc },
        { label: `Compare layers${layerScope}…`, run: () => useLayerTools.getState().open("compare", layerGlyphs), disabled: !hasGlyphs },
        "sep",
        { label: "Merge fonts…", run: () => useBetweenFonts.getState().open("merge", useApp.getState().activeId), disabled: !hasDoc },
        { label: "Compare fonts…", run: () => useBetweenFonts.getState().open("compare", useApp.getState().activeId), disabled: !hasDoc },
        { label: "Interpolate fonts…", run: () => useBetweenFonts.getState().open("interpolate", useApp.getState().activeId), disabled: !hasDoc },
        "sep",
        { label: "Group", shortcut: label("edit.group"), run: act("edit.group"), disabled: !editing },
        { label: "Ungroup", shortcut: label("edit.ungroup"), run: act("edit.ungroup"), disabled: !editing },
        { label: "Hide selection", shortcut: label("edit.hide"), run: act("edit.hide"), disabled: !editing },
        { label: "Lock selection", shortcut: label("edit.lock"), run: act("edit.lock"), disabled: !editing },
        { label: "Show all", shortcut: label("edit.showAll"), run: act("edit.showAll"), disabled: !editing },
        { label: "Unlock all", shortcut: label("edit.unlockAll"), run: act("edit.unlockAll"), disabled: !editing },
        { label: "Objects panel", run: panel("objects"), disabled: !hasDoc },
        "sep",
        {
          label: "Transformations",
          disabled: !hasDoc,
          sub: [
            { label: targets.length > 1 ? `Transform ${targets.length} glyphs…` : "Transform glyphs…", run: () => useGlyphsTransform.getState().open(targets), disabled: !targets.length },
            { label: "Non-linear transform…", run: () => useDistortDialog.getState().open("nonlinear", targets), disabled: !targets.length },
            { label: "Perspective…", run: () => useDistortDialog.getState().open("perspective", targets), disabled: !targets.length },
            "sep",
            { label: "Rotate…", shortcut: label("transform.rotate"), run: act("transform.rotate"), disabled: !editing },
            { label: "Scale…", shortcut: label("transform.scale"), run: act("transform.scale"), disabled: !editing },
            { label: "Reflect…", shortcut: label("transform.reflect"), run: act("transform.reflect"), disabled: !editing },
            { label: "Repeat transform", shortcut: label("edit.repeatTransform"), run: act("edit.repeatTransform"), disabled: !editing },
            "sep",
            { label: "Transform panel", run: panel("transform"), disabled: !hasDoc },
          ],
        },
        { label: "Align…", run: panel("align"), disabled: !hasDoc },
        { label: "Insert text outlines…", run: () => useInsertTextDialog.getState().open(glyphTarget), disabled: !glyphTarget },
        {
          label: "Style",
          disabled: !hasDoc,
          sub: STYLES.flatMap((s, i): Item[] => [
            ...(i > 0 && s.group !== STYLES[i - 1].group ? ["sep" as const] : []),
            { label: s.menu, run: () => useStyleDialog.getState().show(s.kind), disabled: !hasDoc },
          ]),
        },
        "sep",
        {
          label: "Overlap",
          disabled: !editing && !hasGlyphs,
          sub: [
            cleanup("removeOverlap"),
            "sep",
            ...PATHFINDER_OPS.map(({ op, name }): Item => ({
              label: name, run: () => sendEditorCommand({ kind: "pathOp", op }), disabled: !canPathfind,
            })),
          ],
        },
        {
          label: "Simplify",
          disabled: !editing && !hasGlyphs,
          sub: [
            cleanup("simplify"),
            {
              label: "Simplify more…",
              run: () => useSimplifyDialog.getState().open(editorOpen ? "editor" : gridAll ? doc!.grid!.glyphs.map((g) => g.name) : targets),
              disabled: editorOpen ? !editing : !hasGlyphs,
            },
            cleanup("cleanup"),
            { label: "Merge to line", shortcut: label("path.mergeToLine"), run: act("path.mergeToLine"), disabled: !editing },
          ],
        },
        cleanup("addExtrema"),
        cleanup("addInflections"),
        { label: "Find intersections", shortcut: label("path.findIntersections"), run: act("path.findIntersections"), disabled: !editing },
        {
          label: "Round",
          disabled: !editing && !hasGlyphs,
          sub: [cleanup("round"), cleanup("roundHundredths"), cleanup("cluster")],
        },
        "sep",
        cleanup("correctDirection"),
        pathOp("reverse"),
        { label: "Clockwise", run: act("path.clockwise"), disabled: !editing },
        { label: "Counter-clockwise", run: act("path.counterClockwise"), disabled: !editing },
        {
          label: "Order",
          disabled: !editing,
          sub: [
            { label: "First", run: act("path.orderFirst"), disabled: !editing },
            { label: "Earlier", run: act("path.orderEarlier"), disabled: !editing },
            { label: "Later", run: act("path.orderLater"), disabled: !editing },
            { label: "Last", run: act("path.orderLast"), disabled: !editing },
          ],
        },
        {
          label: editorOpen || targets.length < 2 ? "Canonical start point" : `Canonical start point (${targets.length} glyphs)`,
          run: editorOpen ? act("path.canonicalStart") : () => canonical(targets, true, false),
          disabled: editorOpen ? !editing : !targets.length,
        },
        {
          label: editorOpen || targets.length < 2 ? "Canonical contours" : `Canonical contours (${targets.length} glyphs)`,
          run: editorOpen ? act("path.canonicalContours") : () => canonical(targets, false, true),
          disabled: editorOpen ? !editing : !targets.length,
        },
        "sep",
        { label: "Offset path…", run: () => sendEditorCommand({ kind: "offset" }), disabled: !editing },
        { label: "Expand stroke", run: () => sendEditorCommand({ kind: "outlineStroke" }), disabled: !editing },
        { label: "Shape ↔ stroke", shortcut: label("path.toggleStroke"), run: act("path.toggleStroke"), disabled: !editorOpen },
        "sep",
        { label: "Corners…", run: panel("corners"), disabled: !hasDoc },
        { label: "Components…", run: panel("components"), disabled: !hasDoc },
        { label: "Anchors…", run: panel("anchors"), disabled: !hasDoc },
        { label: "Background…", run: panel("background"), disabled: !hasDoc },
      ],
    },
    {
      title: "Hints",
      items: [
        { label: `AutoHint${hintAll}`, run: autoHint, disabled: !hasGlyphs },
        { label: `AutoInstr${hintAll}`, run: autoInstruct, disabled: !hasGlyphs || !doc?.summary.isQuadratic },
        "sep",
        // Hints by hand, in the open glyph: a stem from the picked points, or the list of its hints.
        { label: "Add horizontal hint", run: act("hint.addH"), disabled: !editing },
        { label: "Add vertical hint", run: act("hint.addV"), disabled: !editing },
        { label: "Add diagonal hint", run: act("hint.addD"), disabled: !editing },
        { label: "Review hints…", run: () => useHintReview.getState().show(true), disabled: !editorOpen || !openHints },
        // On for the open glyph or the selected ones; with nothing picked it would mark every glyph, so it waits.
        { label: "Don't autohint", run: toggleDontAutohint, checked: !!openHints?.manual && editorOpen, disabled: !hasDoc || (!editorOpen && !hasSelection) },
        "sep",
        { label: `Clear hints${hintAll}`, run: clearHints, disabled: !hasGlyphs },
        {
          label: "Clear only",
          disabled: !hasGlyphs,
          sub: [
            { label: `Horizontal hints${hintAll}`, run: () => clearHintsOf("h") },
            { label: `Vertical hints${hintAll}`, run: () => clearHintsOf("v") },
            { label: `Diagonal hints${hintAll}`, run: () => clearHintsOf("d") },
          ],
        },
        { label: `Clear instructions${hintAll}`, run: clearInstructions, disabled: !hasGlyphs },
        // TrueType instructions by hand: the open glyph's (or the one selected glyph's), and the font-wide tables.
        { label: "Edit instructions…", run: () => instrGlyph && useInstructions.getState().show({ kind: "glyph", glyph: instrGlyph }), disabled: !instrGlyph || !doc?.summary.isQuadratic },
        { label: "Instruction tables…", run: () => useInstructions.getState().show({ kind: "tables" }), disabled: !hasDoc || !doc?.summary.isQuadratic },
        { label: "Remove instruction tables", run: removeInstructionTables, disabled: !hasDoc || !doc?.summary.isQuadratic },
        "sep",
        { label: "Show hints", run: toggleHints, checked: hintsOn, disabled: !editorOpen },
        { label: "Hinting values…", run: () => useHintsDialog.getState().show(true), disabled: !hasDoc },
        // What the hints do at screen sizes (FreeType), and which stems and heights the font uses most.
        { label: "Grid fit preview…", run: () => { const n = hintTargets(); if (n?.length) useGridFit.getState().show(n.slice(0, 24)); }, disabled: !editorOpen && !hasSelection },
        { label: "Histogram…", run: () => useHistogram.getState().show(true), disabled: !hasGlyphs },
      ],
    },
    {
      title: "Glyph",
      items: [
        { label: "New glyph…", run: openNewGlyph, disabled: !hasDoc },
        {
          label: "Add glyphs",
          disabled: !hasDoc,
          sub: [
            ...GLYPH_SETS.map((s): Item => ({ label: s.label, run: () => addGlyphs(s.unicodes), disabled: !hasDoc })),
            "sep",
            { label: "Custom…", run: openAddGlyphs, disabled: !hasDoc },
          ],
        },
        {
          label: "Build accented glyphs",
          disabled: !hasDoc,
          sub: [
            { label: targets.length === 1 ? `Only ${targets[0]}` : targets.length ? `Selected (${targets.length})` : "Selected", run: () => buildAccented(targets), disabled: !targets.length },
            { label: "All empty ones", run: () => buildAccented(), disabled: !hasDoc },
          ],
        },
        "sep",
        { label: glyphTarget ? `Rename ${glyphTarget}…` : "Rename glyph…", shortcut: "F2", run: () => openRenameGlyph(), disabled: !glyphTarget },
        { label: `Rename many${count || (targets.length ? ` (${targets[0]})` : "")}…`, run: openMassRename, disabled: !targets.length },
        {
          label: "Name by Unicode",
          disabled: !hasGlyphs,
          sub: [
            { label: `Standard names (a, aacute, uni0259)${targets.length ? count || ` (${targets[0]})` : " (all glyphs)"}`, run: () => nameByUnicode("agl") },
            { label: `uniXXXX names (uni0061)${targets.length ? count || ` (${targets[0]})` : " (all glyphs)"}`, run: () => nameByUnicode("uni") },
          ],
        },
        { label: `Detach Unicode${count}`, run: detachUnicode, disabled: !targets.some((n) => doc?.grid?.glyphs.find((g) => g.name === n)?.unicode != null) },
        { label: `Duplicate${count}`, shortcut: doc?.editing ? undefined : "Ctrl+D", run: () => duplicateGlyphs(), disabled: !targets.length },
        { label: `Delete${count}`, shortcut: doc?.editing ? undefined : "Del", run: () => deleteGlyphs(), disabled: !targets.length },
        "sep",
        { label: "Copy outline", shortcut: inGrid ? "Ctrl+C" : undefined, run: () => copyGlyphsToClipboard(), disabled: !inGrid || !glyphTarget },
        { label: `Paste into${count || " glyph"}`, shortcut: inGrid ? "Ctrl+V" : undefined, run: () => pasteClipboardIntoGlyphs(), disabled: !inGrid || !targets.length },
        { label: targets.length ? `Copy ${some(targets)} as reference` : "Copy as reference", run: () => copyReference(targets), disabled: !targets.length },
        {
          label: copied.length ? `Paste ${some(copied)} as component${doc?.editing ? "" : count}` : "Paste as component",
          run: () => pasteAsComponent(targets),
          disabled: !copied.length || !targets.length || (copied.length > 1 && copied.length !== targets.length),
        },
        { label: copied.length === 1 ? `Same glyph as ${copied[0]}${count}` : "Same glyph as", run: () => sameGlyphAs(targets), disabled: copied.length !== 1 || !targets.length || !!doc?.editing },
        "sep",
        { label: glyphTarget ? `Show dependents of ${glyphTarget}…` : "Show dependents…", run: () => useDependents.getState().show(glyphTarget), disabled: !glyphTarget },
        { label: `Build duplicate${count || (targets.length ? ` (${targets[0]})` : "")}`, run: () => buildDuplicates(targets), disabled: !targets.length },
        { label: "Build missing duplicates", run: () => buildDuplicates(), disabled: !hasDoc },
        "sep",
        {
          label: "Mark color",
          disabled: !targets.length,
          sub: [
            ...MARK_COLORS.map((c): Item => ({ label: c.name, run: () => setMarkColor(c.value), disabled: !targets.length })),
            "sep",
            { label: "Clear", run: () => setMarkColor(null), disabled: !marked },
          ],
        },
      ],
    },
    {
      title: "View",
      items: [
        { label: "Zoom in", shortcut: label("view.zoomIn"), run: act("view.zoomIn"), disabled: !editorOpen },
        { label: "Zoom out", shortcut: label("view.zoomOut"), run: act("view.zoomOut"), disabled: !editorOpen },
        { label: "Fit glyph", shortcut: label("view.fit"), run: act("view.fit"), disabled: !editorOpen },
        { label: "Actual size", shortcut: label("view.actualSize"), run: act("view.actualSize"), disabled: !editorOpen },
        "sep",
        { label: "Next glyph", shortcut: "Ctrl+]", run: () => stepGlyph(1), disabled: !hasGlyphs },
        { label: "Previous glyph", shortcut: "Ctrl+[", run: () => stepGlyph(-1), disabled: !hasGlyphs },
        { label: "Next defined glyph", run: () => stepGlyph(1, true), disabled: !hasGlyphs },
        { label: "Previous defined glyph", run: () => stepGlyph(-1, true), disabled: !hasGlyphs },
        { label: former ? `Former glyph (${former})` : "Former glyph", run: goToFormerGlyph, disabled: !former },
        { label: "Go to glyph…", shortcut: "Ctrl+Alt+G", run: openGoto, disabled: !hasGlyphs },
        "sep",
        {
          label: "Show",
          sub: [
            { label: "Handles", shortcut: label("view.handles"), run: act("view.handles"), disabled: !editorOpen, checked: handles },
            { label: "Tunni lines", shortcut: label("view.tunni"), run: toggleTunni, checked: tunni },
            { label: "Curvature comb", shortcut: label("view.comb"), run: toggleComb, checked: comb },
            { label: "Sample letter", shortcut: label("view.sample"), run: toggleSample, checked: sample },
            { label: "Bounding box", shortcut: label("view.boundingBox"), run: toggleBoundingBox, checked: boundingBox },
            { label: "Glyph preview", shortcut: label("view.preview"), run: toggleGlyphPreview, checked: glyphPreview, disabled: !editorOpen },
            "sep",
            { label: "Extrema", run: () => toggleQa("extrema"), checked: qa.extrema },
            { label: "Inflections", run: () => toggleQa("inflections"), checked: qa.inflections },
            { label: "Almost level lines and handles", run: () => toggleQa("almostLevel"), checked: qa.almostLevel },
            { label: "Point numbers", run: () => toggleQa("pointNumbers"), checked: qa.pointNumbers },
            { label: "Component names", run: () => toggleQa("componentNames"), checked: qa.componentNames },
            { label: "Point info", run: () => toggleQa("pointInfo"), checked: qa.pointInfo },
            { label: "Outline before dragging", run: () => toggleQa("dragOutline"), checked: qa.dragOutline },
            "sep",
            { label: "Tool previews", run: toggleToolPreviews, checked: toolPreviews },
          ],
        },
        {
          label: "Glyph grid",
          sub: [
            ...GRID_LABELS.map(([id, name]): Item => ({ label: name, run: () => useGridView.getState().setLabel(id), checked: gridLabel === id })),
            "sep",
            ...GRID_LINES.map(([id, name]): Item => ({ label: name, run: () => useGridView.getState().toggleLine(id), checked: gridLines[id] })),
          ],
        },
        {
          label: "Combinations",
          sub: [
            { label: "Kerning pairs", run: () => useApp.getState().setView("metrics"), disabled: !hasDoc },
            { label: "Anchored pairs…", run: () => useCombinations.getState().open("anchors"), disabled: !hasDoc },
            { label: "Ligatures…", run: () => useCombinations.getState().open("ligatures"), disabled: !hasDoc },
          ],
        },
        {
          label: "Colour glyphs",
          sub: [
            { label: "In colour", run: () => useColorView.getState().setOn(!colorOn), checked: colorOn },
            ...Array.from({ length: paletteCount }, (_, i): Item => ({
              label: `Palette ${i + 1}`,
              run: () => useColorView.getState().setPalette(i),
              checked: colorOn && Math.min(colorPalette, paletteCount - 1) === i,
              disabled: !colorOn,
            })),
          ],
        },
        {
          label: "Snap",
          sub: [
            { label: "Snapping", shortcut: label("view.snap"), run: toggleSnap, checked: snap },
            { label: "Snap to grid", shortcut: label("view.grid"), run: toggleGrid, checked: grid },
          ],
        },
        "sep",
        ...FONT_VIEWS.map(([id, name]): Item => ({
          label: name,
          run: () => useApp.getState().setView(id),
          disabled: !hasDoc,
          checked: hasDoc && !doc.editing && doc.view === id,
        })),
      ],
    },
    {
      title: "Metrics",
      items: [
        { label: "Metrics & kerning", run: () => useApp.getState().setView("metrics"), disabled: !hasDoc },
        { label: "Width & sidebearings…", run: panel("metrics"), disabled: !hasDoc },
        "sep",
        { label: "Update metrics", run: () => updateMetrics(), disabled: !hasDoc },
        "sep",
        { label: "Center in width", run: () => centerInWidth(), disabled: !hasDoc || !selection.length },
        { label: "Thirds in width", run: () => thirdsInWidth(targets), disabled: !targets.length },
        { label: "Set width…", run: () => useSpacingDialog.getState().open("width"), disabled: !hasDoc || !selection.length },
        { label: "Set sidebearings…", run: () => useSpacingDialog.getState().open("bearings"), disabled: !targets.length },
        "sep",
        { label: glyphTarget ? `Copy metrics of ${glyphTarget}` : "Copy metrics", run: () => copyMetrics(glyphTarget ?? undefined), disabled: !glyphTarget },
        ...pasteItems(copiedMetrics).map((p): Item => ({ label: p.label, run: () => pasteMetrics(p.what, targets), disabled: !p.ok || !targets.length })),
        "sep",
        { label: targets.length ? `Remove kerning pairs of ${some(targets)}…` : "Remove kerning pairs…", run: () => removeKerningPairs(targets), disabled: !targets.length },
        { label: "Remove all kerning pairs…", run: () => removeKerningPairs(), disabled: !hasDoc },
        "sep",
        { label: "Vertical metrics…", run: () => useVertical.getState().show(true, targets), disabled: !hasDoc },
        { label: "Space from controls…", run: () => useSpacingDialog.getState().open("controls"), disabled: !hasDoc },
        {
          label: "Suggest kerning…",
          run: () => {
            useKernTab.getState().setTab("suggest");
            panel("kerning")();
          },
          disabled: !hasDoc,
        },
      ],
    },
    {
      title: "CID",
      items: [
        { label: "Convert to CID…", run: () => useCidDialog.getState().show("convert"), disabled: !hasGlyphs || isCid },
        { label: "Convert by CMap…", run: () => void startByCMap("convert"), disabled: !hasGlyphs || isCid },
        { label: "Flatten", run: flattenCid, disabled: !isCid },
        { label: "Flatten by CMap…", run: () => void startByCMap("flatten"), disabled: !isCid },
        "sep",
        {
          label: "Subfont",
          disabled: !cid?.isCid,
          sub: cid?.isCid
            ? cid.subfonts.map((sf): Item => ({
                label: `${sf.name} (${sf.glyphs} glyph${sf.glyphs === 1 ? "" : "s"})`,
                run: () => selectSubfont(sf.index),
                checked: sf.index === cid.current,
              }))
            : [],
        },
        { label: "Add subfont", run: addSubfont, disabled: !isCid },
        { label: "Insert font…", run: insertFont, disabled: !isCid },
        { label: "Remove subfont", run: removeSubfont, disabled: !cid?.isCid || cid.subfonts.length < 2 },
        "sep",
        { label: "CID font info…", run: () => useCidDialog.getState().show("info"), disabled: !isCid },
      ],
    },
    {
      title: "MM",
      items: [
        { label: "Masters…", run: panel("masters"), disabled: !hasDoc },
        { label: "Open family (.designspace)…", run: () => openFont() },
        {
          label: "Export variable font…",
          run: () => {
            if (!family) return;
            panel("masters")();
            exportVariableFont(family);
          },
          disabled: !family || family.masters.length < 2 || family.masters.some((m) => !m.fontId),
        },
      ],
    },
    {
      title: "Window",
      items: [
        { label: "AI designer", run: () => useApp.getState().setAiPanel(!aiPanel), disabled: !hasDoc, checked: aiPanel },
        { label: "AI apps (MCP)…", run: () => useApp.getState().setAiOpen(true), disabled: !ready },
        { label: unseenWarnings ? `Warnings (${unseenWarnings} new)…` : "Warnings…", run: () => useWarnings.getState().show(true) },
        "sep",
        // Panels in alphabetical order, as in other design apps; a tick shows the panel is in the dock.
        ...(Object.keys(PANEL_TITLES) as PanelId[])
          .sort((a, b) => PANEL_TITLES[a].localeCompare(PANEL_TITLES[b]))
          .map((id): Item => ({
            label: PANEL_TITLES[id],
            run: () => (dockHidden.includes(id) ? useDock.getState().reveal(id, true) : useDock.getState().setHidden(id, true)),
            disabled: !hasDoc,
            checked: !dockHidden.includes(id),
          })),
        "sep",
        { label: "Panels as icons", run: () => useDock.getState().setIcons(!dockIcons), disabled: !hasDoc, checked: dockIcons },
        { label: "Reset panels", run: () => useDock.getState().reset(), disabled: !hasDoc },
        "sep",
        // Workspaces: saved arrangements of the panels; the tick marks the one last chosen.
        ...[...BUILTIN_WORKSPACES, ...workspaces].map((w): Item => ({
          label: `Workspace: ${w.name}`,
          run: () => useDock.getState().useWorkspace(w.name),
          disabled: !hasDoc,
          checked: workspace === w.name,
        })),
        { label: "Save workspace…", run: () => useDock.getState().setSavingWorkspace(true), disabled: !hasDoc },
        ...(workspaces.some((w) => w.name === workspace)
          ? [{ label: `Delete workspace ${workspace}`, run: () => useDock.getState().deleteWorkspace(workspace) } as Item]
          : []),
      ],
    },
    {
      title: "Help",
      items: [
        { label: "User guide", shortcut: "F1", run: () => useGuide.getState().show(true) },
        { label: "Command palette…", shortcut: "Ctrl+K", run: () => usePalette.getState().show("palette") },
        { label: "Keyboard shortcuts", shortcut: "Ctrl+/", run: () => usePalette.getState().show("shortcuts") },
        { label: "Check for updates…", run: () => useUpdater.getState().checkNow(true) },
        "sep",
        { label: "About BilicFont Editor", run: () => useAbout.getState().setOpen(true) },
      ],
    },
  ];
}

export default function MenuBar() {
  const menus = useMenus();
  const [open, setOpen] = useState<number | null>(null);
  // The open submenu: its item's index in the open menu.
  const [sub, setSub] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // What had focus before the menu took it (the canvas, a field): it gets focus back after a command, so shortcuts
  // like Ctrl+Z keep working without another click.
  const returnFocus = useRef<HTMLElement | null>(null);
  const rememberFocus = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && !barRef.current?.contains(el)) returnFocus.current = el;
  };
  const giveFocusBack = () =>
    requestAnimationFrame(() => {
      const el = returnFocus.current;
      const now = document.activeElement;
      // Leave focus alone if the command moved it somewhere on purpose (a dialog, a field).
      const stray = !now || now === document.body || barRef.current?.contains(now);
      if (el?.isConnected && stray) el.focus();
    });

  useEffect(() => setSub(null), [open]);

  // Close on a click elsewhere or when the window loses focus.
  useEffect(() => {
    if (open === null) return;
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null);
    };
    const onBlur = () => setOpen(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [open]);

  const listIn = (el: Element | null | undefined) =>
    [...(el?.querySelectorAll<HTMLButtonElement>(
      ":scope > [role^='menuitem']:not(:disabled), :scope > .menubar-subwrap > [role^='menuitem']:not(:disabled)",
    ) ?? [])];
  const items = (i: number) => listIn(barRef.current?.querySelector(`[data-menu="${i}"] > .menubar-dropdown`));
  const focusItem = (i: number, which: "first" | "last") =>
    requestAnimationFrame(() => {
      const list = items(i);
      (which === "first" ? list[0] : list[list.length - 1])?.focus();
    });
  const openable = (i: number) => !menus[i].later;
  const openMenu = (i: number, focus?: "first" | "last") => {
    if (!openable(i)) return;
    rememberFocus();
    setOpen(i);
    if (focus) focusItem(i, focus);
  };
  const close = (refocus: boolean) => {
    const was = open;
    setOpen(null);
    if (refocus && was !== null) barRef.current?.querySelectorAll<HTMLButtonElement>(".menubar-title")[was]?.focus();
  };
  const runItem = (run: () => unknown) => {
    close(false);
    run();
    giveFocusBack();
  };

  // A menu opened with the mouse leaves focus where it was (the canvas, say), so Escape would reach that instead and
  // close the glyph editor. While a menu is open, Escape closes the menu (or its submenu) and goes no further.
  useEffect(() => {
    if (open === null) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || barRef.current?.contains(document.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      if (sub !== null) setSub(null);
      else setOpen(null);
    };
    window.addEventListener("keydown", onEsc, true);
    return () => window.removeEventListener("keydown", onEsc, true);
  }, [open, sub]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const n = menus.length;
    if (open === null) return;
    const inSub = (document.activeElement as HTMLElement | null)?.closest(".menubar-sub");
    if (e.key === "Escape") {
      e.preventDefault();
      if (inSub) {
        setSub(null);
        (inSub.parentElement?.querySelector(":scope > button") as HTMLButtonElement | null)?.focus();
      } else close(true);
    } else if (e.key === "ArrowLeft" && inSub) {
      e.preventDefault();
      setSub(null);
      (inSub.parentElement?.querySelector(":scope > button") as HTMLButtonElement | null)?.focus();
    } else if (e.key === "ArrowRight" && (document.activeElement as HTMLElement | null)?.dataset.sub !== undefined) {
      e.preventDefault();
      const el = document.activeElement as HTMLElement;
      setSub(Number(el.dataset.sub));
      requestAnimationFrame(() => listIn(el.parentElement?.querySelector(".menubar-sub"))[0]?.focus());
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      // Step to the next openable menu, skipping those not built yet.
      let i = open;
      do i = (i + (e.key === "ArrowRight" ? 1 : n - 1)) % n;
      while (!openable(i));
      openMenu(i, "first");
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const list = inSub ? listIn(inSub) : items(open);
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = at < 0 ? (e.key === "ArrowDown" ? 0 : list.length - 1) : (at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length;
      list[next]?.focus();
    }
  };

  const renderItems = (list: Item[], nested: boolean) =>
    list.map((it, j) => {
      if (it === "sep") return <div key={`sep${j}`} className="menubar-sep" role="separator" />;
      if ("sub" in it) {
        const shown = !nested && sub === j && !it.disabled;
        return (
          <div key={it.label} className="menubar-subwrap" onMouseEnter={() => !nested && setSub(j)}>
            <button
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={shown}
              data-sub={j}
              disabled={it.disabled}
              className={shown ? "open" : ""}
              onClick={() => setSub(j)}
            >
              <span className="menubar-check" aria-hidden="true" />
              <span className="menubar-label">{it.label}</span>
              <span className="menubar-shortcut menubar-arrow" aria-hidden="true">›</span>
            </button>
            {shown ? (
              <div className="menubar-dropdown menubar-sub" role="menu" aria-label={it.label}>
                {renderItems(it.sub, true)}
              </div>
            ) : null}
          </div>
        );
      }
      return (
        <button
          key={it.label}
          role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={it.checked === undefined ? undefined : it.checked}
          disabled={it.disabled}
          onMouseEnter={() => !nested && setSub(null)}
          onClick={() => runItem(it.run)}
        >
          <span className="menubar-check" aria-hidden="true">{it.checked ? "✓" : ""}</span>
          <span className="menubar-label">{it.label}</span>
          <span className="menubar-shortcut">{it.shortcut ?? ""}</span>
        </button>
      );
    });

  return (
    <div className="menubar" role="menubar" aria-label="Main menu" ref={barRef} onKeyDown={onKeyDown} onMouseDownCapture={rememberFocus}>
      {menus.map((m, i) => (
        <div key={m.title} className="menubar-menu" data-menu={i}>
          <button
            className={`menubar-title${open === i ? " open" : ""}${m.later ? " later" : ""}`}
            role="menuitem"
            aria-haspopup={m.later ? undefined : "menu"}
            aria-expanded={m.later ? undefined : open === i}
            aria-disabled={m.later ? true : undefined}
            title={m.later}
            onMouseDown={(e) => {
              e.preventDefault();
              if (m.later) return;
              setOpen(open === i ? null : i);
            }}
            onMouseEnter={() => open !== null && open !== i && openable(i) && setOpen(i)}
            onKeyDown={(e) => {
              if (m.later) return;
              if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                openMenu(i, "first");
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                openMenu(i, "last");
              }
            }}
          >
            {m.title}
          </button>
          {open === i ? (
            <div className="menubar-dropdown" role="menu" aria-label={m.title}>
              {renderItems(m.items, false)}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
