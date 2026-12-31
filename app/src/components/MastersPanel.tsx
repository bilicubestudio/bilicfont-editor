// Masters panel (M15): the family of masters this font belongs to, its axes, its masters and their places on the axes.
import { useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { save } from "@tauri-apps/plugin-dialog";
import { engine, type Family, type FamilyAxis } from "../engine";
import { useFamily } from "../family";
import { useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";

const AXES: { tag: string; name: string; min: number; def: number; max: number }[] = [
  { tag: "wght", name: "Weight", min: 100, def: 400, max: 900 },
  { tag: "wdth", name: "Width", min: 75, def: 100, max: 125 },
  { tag: "opsz", name: "Optical size", min: 8, def: 12, max: 72 },
  { tag: "slnt", name: "Slant", min: -12, def: 0, max: 0 },
];

const dirOf = (path: string | null | undefined) => (path ? path.replace(/[\\/][^\\/]*$/, "") : "");
const sep = (path: string) => (path.includes("\\") ? "\\" : "/");

export function MastersPanel({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const fam = useFamily((s) => s.byFont[fontId]);
  const load = useFamily((s) => s.load);
  useEffect(() => {
    load(fontId);
  }, [fontId, doc.changes, doc.summary.savePath, load]);
  if (fam === undefined) return <div className="dock-hint">…</div>;
  return fam ? <FamilyEditor doc={doc} fam={fam} /> : <StartFamily doc={doc} />;
}

function StartFamily({ doc }: { doc: OpenDoc }) {
  const run = useApp((s) => s.run);
  const [axis, setAxis] = useState(AXES[0]);
  const [range, setRange] = useState({ min: 300, def: 400, max: 700 });
  const start = () =>
    run("Starting a family", () =>
      engine.familyCreate(doc.summary.id, [{ tag: axis.tag, name: axis.name, minimum: range.min, default: range.def, maximum: range.max }]),
    ).then((f) => f && useFamily.getState().put(f));
  return (
    <div className="dock-rows masters">
      <p className="dock-hint">
        Make this font the first master of a family, then add masters such as Light and Bold. Each master is its own .sfd; the family is saved as a
        .designspace file.
      </p>
      <section className="masters-section">
        <div className="masters-head">
          <span className="dock-sub">Axis</span>
        </div>
        <select
          value={axis.tag}
          aria-label="Axis"
          onChange={(e) => {
            const a = AXES.find((x) => x.tag === e.target.value)!;
            setAxis(a);
            setRange(a.tag === "wght" ? { min: 300, def: 400, max: 700 } : { min: a.min, def: a.def, max: a.max });
          }}
        >
          {AXES.map((a) => (
            <option key={a.tag} value={a.tag}>
              {a.name} ({a.tag})
            </option>
          ))}
        </select>
        <div className="axis-range axis-labels" aria-hidden="true">
          <span />
          <span>Min</span>
          <span>Default</span>
          <span>Max</span>
        </div>
        <div className="axis-range">
          <span className="axis-name">{axis.name}</span>
          <NumberField value={range.min} onCommit={(v) => setRange({ ...range, min: v })} title={`${axis.name} minimum`} />
          <NumberField value={range.def} onCommit={(v) => setRange({ ...range, def: v })} title={`${axis.name} default`} />
          <NumberField value={range.max} onCommit={(v) => setRange({ ...range, max: v })} title={`${axis.name} maximum`} />
        </div>
        <p className="dock-hint">This font becomes the master at the default ({range.def}).</p>
        <button className="panel-action default" onClick={start} disabled={!(range.min <= range.def && range.def <= range.max && range.min < range.max)}>
          Start a family
        </button>
      </section>
    </div>
  );
}

function FamilyEditor({ doc, fam }: { doc: OpenDoc; fam: Family }) {
  const run = useApp((s) => s.run);
  const docs = useApp((s) => s.docs);
  const setActive = useApp((s) => s.setActive);
  const addDoc = useApp((s) => s.addDoc);
  const put = useFamily((s) => s.put);
  const [newName, setNewName] = useState("");
  const [newLoc, setNewLoc] = useState<Record<string, number>>(() => Object.fromEntries(fam.axes.map((a) => [a.name, a.maximum])));
  const [link, setLink] = useState("");

  const update = (changes: Parameters<typeof engine.familyUpdate>[1]) => run("Changing the family", () => engine.familyUpdate(fam.id, changes)).then((f) => f && put(f));
  const setAxis = (i: number, patch: Partial<FamilyAxis>) => update({ axes: fam.axes.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const addMaster = async () => {
    const from = fam.defaultFontId ?? doc.summary.id;
    const base = docs[from]?.summary.savePath ?? doc.summary.savePath;
    const stem = fam.familyName.replace(/\s+/g, "");
    const path = await save({
      defaultPath: base ? `${dirOf(base)}${sep(base)}${stem}-${newName.replace(/\s+/g, "")}.sfd` : `${stem}-${newName.replace(/\s+/g, "")}.sfd`,
      filters: [{ name: "FontForge source", extensions: ["sfd"] }],
    });
    if (!path) return;
    const r = await run("Making a master", () => engine.familyAddMaster(fam.id, from, newName.trim(), newLoc, path));
    if (!r) return;
    await addDoc(r.font);
    put(r);
  };
  const saveFamily = async () => {
    let path = fam.path ?? undefined;
    if (!path) {
      const base = docs[fam.defaultFontId ?? ""]?.summary.savePath;
      const chosen = await save({
        defaultPath: base ? `${dirOf(base)}${sep(base)}${fam.familyName.replace(/\s+/g, "")}.designspace` : `${fam.familyName.replace(/\s+/g, "")}.designspace`,
        filters: [{ name: "Family of masters", extensions: ["designspace"] }],
      });
      if (!chosen) return;
      path = chosen;
    }
    const f = await run("Saving the family", () => engine.familySave(fam.id, path));
    if (f) put(f);
  };
  const linkable = Object.values(docs).filter((d) => !fam.masters.some((m) => m.fontId === d.summary.id));
  const unsaved = fam.masters.filter((m) => m.fontId && !m.path);

  const cols = { "--axes": fam.axes.length } as React.CSSProperties;

  return (
    <div className="dock-rows masters" style={cols}>
      <div className="masters-head masters-title">
        <strong>{fam.familyName}</strong>
        <button className="icon" onClick={saveFamily} title={fam.path ? `Save the family and its masters (${fam.path})` : "Save the family as a .designspace file, with its masters"} aria-label="Save family">
          <Save aria-hidden="true" />
        </button>
      </div>
      {unsaved.length ? <p className="dock-hint dialog-warning">Save {unsaved.map((m) => m.name).join(", ")} as .sfd before saving the family.</p> : null}

      <section className="masters-section">
        <div className="masters-head">
          <span className="dock-sub">Axes</span>
        </div>
        <div className="axis-range axis-labels" aria-hidden="true">
          <span />
          <span>Min</span>
          <span>Default</span>
          <span>Max</span>
        </div>
        {fam.axes.map((a, i) => (
          <div key={a.tag} className="axis-range" title={`${a.name} (${a.tag})`}>
            <span className="axis-name">{a.name}</span>
            <NumberField value={a.minimum} onCommit={(v) => setAxis(i, { minimum: v })} title={`${a.name} minimum`} />
            <NumberField value={a.default} onCommit={(v) => setAxis(i, { default: v })} title={`${a.name} default`} />
            <NumberField value={a.maximum} onCommit={(v) => setAxis(i, { maximum: v })} title={`${a.name} maximum`} />
          </div>
        ))}
      </section>

      <section className="masters-section">
        <div className="masters-head">
          <span className="dock-sub">Masters</span>
        </div>
        <ColumnLabels fam={fam} />
        {fam.masters.map((m) => (
          <div key={m.fontId ?? m.name} className={`master-row${m.fontId === doc.summary.id ? " current" : ""}${m.isDefault ? " default" : ""}`}>
            <input
              className="master-name"
              title={m.isDefault ? "Default master: at the default of every axis" : undefined}
              defaultValue={m.name}
              key={m.name}
              aria-label={`Name of master ${m.name}`}
              onBlur={(e) => m.fontId && e.target.value.trim() && e.target.value.trim() !== m.name && update({ masters: [{ fontId: m.fontId, name: e.target.value.trim() }] })}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
            {fam.axes.map((a) => (
              <NumberField
                key={a.name}
                value={m.location[a.name]}
                disabled={!m.fontId}
                onCommit={(v) => m.fontId && update({ masters: [{ fontId: m.fontId, location: { ...m.location, [a.name]: v } }] })}
                title={`${a.name} of ${m.name}`}
              />
            ))}
            {!m.fontId || !docs[m.fontId] ? (
              <span className="master-state" title={m.path ?? ""}>closed</span>
            ) : m.fontId === doc.summary.id ? (
              <span className="master-state" title="The font in front">shown</span>
            ) : (
              <button className="link" onClick={() => setActive(m.fontId!)} title={`Show ${m.name} (${m.path ?? "not saved yet"})`}>
                Show
              </button>
            )}
            <button
              className="icon"
              disabled={m.isDefault || !m.fontId}
              onClick={() => run("Changing the family", () => engine.familyRemoveMaster(fam.id, m.fontId!)).then(() => useFamily.getState().refreshAll())}
              title={m.isDefault ? "The default master stays" : `Take ${m.name} out of the family (the font stays open)`}
              aria-label={`Remove master ${m.name}`}
            >
              <Trash2 aria-hidden="true" />
            </button>
          </div>
        ))}
        <div className="master-row master-new">
          <input className="master-name" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Name of the new master" placeholder="New master" title="Name of a new master, such as Light or Bold" />
          {fam.axes.map((a) => (
            <NumberField key={a.name} value={newLoc[a.name] ?? a.maximum} onCommit={(v) => setNewLoc({ ...newLoc, [a.name]: v })} title={`${a.name} of the new master`} />
          ))}
          <span />
          <button className="icon" onClick={addMaster} disabled={!newName.trim()} title="New master: copy the default master into a new .sfd at this location, to draw it heavier or lighter" aria-label="Add master">
            <Plus aria-hidden="true" />
          </button>
        </div>
        {linkable.length ? (
          <div className="master-link">
            <select value={link} onChange={(e) => setLink(e.target.value)} aria-label="Open font to add as a master">
              <option value="">Add an open font…</option>
              {linkable.map((d) => (
                <option key={d.summary.id} value={d.summary.id}>
                  {d.summary.fullName || d.summary.familyName}
                </option>
              ))}
            </select>
            <button
              disabled={!link}
              onClick={() => run("Changing the family", () => engine.familyLinkMaster(fam.id, link, newLoc)).then((f) => f && (put(f), setLink("")))}
              title={`Add this open font as a master at ${fam.axes.map((a) => newLoc[a.name] ?? a.maximum).join(", ")} (the location in the new master row)`}
            >
              Add
            </button>
          </div>
        ) : null}
      </section>

      <Instances fam={fam} update={update} />
      <VariableFont fam={fam} />

      <Compatibility fam={fam} />
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  missing: "Missing",
  extra: "Extra",
  contourCount: "Contours",
  pointStructure: "Points",
  contourOrder: "Order",
  startPoint: "Start point",
  direction: "Direction",
  components: "Components",
  anchors: "Anchors",
  kerningGroups: "Kerning",
};

/** Compatibility between the masters: what keeps glyphs from interpolating, with the safe fixes one click away. */
function Compatibility({ fam }: { fam: Family }) {
  const run = useApp((s) => s.run);
  const report = useFamily((s) => s.compat[fam.id]);
  const setCompat = useFamily((s) => s.setCompat);
  const check = () => run("Checking masters", () => engine.familyCheck(fam.id)).then((r) => r && setCompat(r));
  const fix = () => run("Matching masters", () => engine.familyFix(fam.id)).then((r) => r && setCompat(r));
  const show = (fontId: string, glyph: string | null) => {
    const app = useApp.getState();
    app.setActive(fontId);
    if (glyph) app.openGlyph(glyph);
  };
  const fixable = report?.masters.reduce((n, m) => n + m.fixable, 0) ?? 0;
  if (fam.masters.length < 2) return null;
  return (
    <section className="masters-section">
      <div className="masters-head">
        <span className="dock-sub">Compatibility</span>
        <button className="link" onClick={check} title="Check that every glyph can be interpolated between the masters">
          {report ? "Check again" : "Check"}
        </button>
      </div>
      {!report ? (
        <p className="dock-hint">Check that every glyph has the same contours and points in every master, so it can be interpolated.</p>
      ) : report.compatible ? (
        <p className="compat-ok">All open masters are compatible.</p>
      ) : (
        <>
          <p className="dock-hint">
            {Object.keys(report.incompatible).length} glyphs do not match every master; they have an orange corner in the grid.
          </p>
          {fixable ? (
            <button className="panel-action" onClick={fix} title="Turn, reverse and reorder contours of the other masters to follow the default master; shapes do not change">
              Fix start points, direction and order ({fixable})
            </button>
          ) : null}
          {report.masters
            .filter((m) => m.issues.length)
            .map((m) => (
              <div key={m.fontId} className="compat-list" aria-label={`Issues in ${m.name}`}>
                <strong>
                  {m.name} ({m.glyphs} glyphs)
                </strong>
                {m.issues.slice(0, 200).map((i, k) => (
                  <div key={k} className={`compat-issue${i.fixable ? " fixable" : ""}`}>
                    {i.glyph ? (
                      <button className="link" onClick={() => show(m.fontId, i.glyph)} disabled={i.kind === "missing"} title={`Open ${i.glyph} in ${m.name}`}>
                        {i.glyph}
                      </button>
                    ) : null}
                    <span className="msg" title={KIND_LABEL[i.kind]}>
                      {i.message}
                    </span>
                  </div>
                ))}
                {m.issues.length > 200 ? <span className="dock-hint">and {m.issues.length - 200} more</span> : null}
              </div>
            ))}
        </>
      )}
      {report?.notOpen.length ? <p className="dock-hint">Not checked (closed): {report.notOpen.join(", ")}.</p> : null}
    </section>
  );
}

/** Export the family as one variable font (.ttf or .woff2); the result is kept for the panel to show. */
export async function exportVariableFont(fam: Family) {
  const base = fam.masters.find((m) => m.isDefault)?.path;
  const file = `${fam.familyName.replace(/\s+/g, "")}-VF.ttf`;
  const path = await save({
    defaultPath: base ? `${dirOf(base)}${sep(base)}${file}` : file,
    filters: [
      { name: "Variable TrueType", extensions: ["ttf"] },
      { name: "Variable web font", extensions: ["woff2"] },
    ],
  });
  if (!path) return;
  const r = await useApp.getState().run("Exporting variable font", () => engine.familyExportVariable(fam.id, path));
  if (!r) return;
  const kb = Math.max(1, Math.round(r.size / 1024));
  const parts = [`Variable font exported: ${r.path.split(/[\\/]/).pop()} (${kb} KB, ${r.instances.length} named instances).`];
  if (r.static.length)
    parts.push(`${r.static.length} glyphs do not match every master and keep the default master's outline: ${r.static.slice(0, 10).join(", ")}${r.static.length > 10 ? " …" : ""}`);
  parts.push(...r.warnings.map((w) => w[0].toUpperCase() + w.slice(1) + "."));
  useFamily.getState().setExported(fam.id, parts.join(" "));
}

/** Axis names over the number columns of the master and instance rows. */
function ColumnLabels({ fam }: { fam: Family }) {
  return (
    <div className="master-row master-labels" aria-hidden="true">
      <span>Name</span>
      {fam.axes.map((a) => (
        <span key={a.name} title={`${a.name} (${a.tag})`}>
          {a.name}
        </span>
      ))}
      <span />
      <span />
    </div>
  );
}

/** One variable font from all the masters. */
function VariableFont({ fam }: { fam: Family }) {
  const note = useFamily((s) => s.exported[fam.id]);
  if (fam.masters.length < 2) return null;
  const closed = fam.masters.filter((m) => !m.fontId).length;
  return (
    <section className="masters-section">
      <div className="masters-head">
        <span className="dock-sub">Variable font</span>
      </div>
      <p className="dock-hint">One font with every style between the masters; masters and instances become its named styles.</p>
      <button className="panel-action" onClick={() => exportVariableFont(fam)} disabled={closed > 0} title={closed ? "Open every master first" : "Export the family as a variable font: .ttf, or .woff2 for the web"}>
        Export variable font…
      </button>
      {note ? <p className="dock-hint">{note}</p> : null}
    </section>
  );
}

const WEIGHTS: [number, string][] = [
  [100, "Thin"], [200, "ExtraLight"], [300, "Light"], [400, "Regular"], [500, "Medium"], [600, "SemiBold"], [700, "Bold"], [800, "ExtraBold"], [900, "Black"],
];

/** Named instances: places on the axes with a style name, saved in the .designspace and exported as static fonts. */
function Instances({ fam, update }: { fam: Family; update: (changes: Parameters<typeof engine.familyUpdate>[1]) => Promise<unknown> }) {
  const run = useApp((s) => s.run);
  const [note, setNote] = useState<string | null>(null);
  if (fam.masters.length < 2) return null;
  const set = (list: Family["instances"]) => update({ instances: list });
  const wght = fam.axes.find((a) => a.tag === "wght");
  const addInstance = () => {
    // The next standard weight between the masters that has no instance yet, else the middle of the axes.
    const taken = new Set(fam.instances.map((i) => i.name));
    const std = wght ? WEIGHTS.find(([v, n]) => v >= wght.minimum && v <= wght.maximum && !taken.has(n) && !fam.masters.some((m) => m.location[wght.name] === v)) : undefined;
    const location = Object.fromEntries(fam.axes.map((a) => [a.name, a === wght && std ? std[0] : Math.round((a.minimum + a.maximum) / 2)]));
    let name = std?.[1] ?? "Instance";
    for (let k = 2; taken.has(name); k++) name = `${std?.[1] ?? "Instance"} ${k}`;
    set([...fam.instances, { name, location }]);
  };
  const exportOne = async (inst: Family["instances"][number]) => {
    const base = fam.masters.find((m) => m.isDefault)?.path;
    const file = `${fam.familyName.replace(/\s+/g, "")}-${inst.name.replace(/\s+/g, "")}.otf`;
    const path = await save({
      defaultPath: base ? `${dirOf(base)}${sep(base)}${file}` : file,
      filters: [
        { name: "OpenType (CFF)", extensions: ["otf"] },
        { name: "TrueType", extensions: ["ttf"] },
        { name: "Web font", extensions: ["woff2", "woff"] },
      ],
    });
    if (!path) return;
    const r = await run(`Exporting ${inst.name}`, () => engine.familyExportInstance(fam.id, path, { instance: inst.name }));
    if (r)
      setNote(
        r.skipped.length
          ? `${inst.name} exported. ${r.skipped.length} glyphs do not match every master and were taken from the default master: ${r.skipped.slice(0, 10).join(", ")}${r.skipped.length > 10 ? " …" : ""}`
          : `${inst.name} exported: ${r.path.split(/[\\/]/).pop()}.`,
      );
  };
  return (
    <section className="masters-section">
      <div className="masters-head">
        <span className="dock-sub">Instances</span>
        <button className="icon" onClick={addInstance} title="Add a named instance between the masters" aria-label="Add instance">
          <Plus aria-hidden="true" />
        </button>
      </div>
      {fam.instances.length ? <ColumnLabels fam={fam} /> : <p className="dock-hint">Named styles between the masters, such as Medium or SemiBold. Preview them in Preview; export each as a static font.</p>}
      {fam.instances.map((inst, k) => (
        <div key={inst.name} className="master-row">
          <input
            className="master-name"
            defaultValue={inst.name}
            aria-label={`Name of instance ${inst.name}`}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== inst.name) set(fam.instances.map((x, j) => (j === k ? { ...x, name: v } : x)));
              else e.target.value = inst.name;
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          {fam.axes.map((a) => (
            <NumberField
              key={a.name}
              value={inst.location[a.name]}
              onCommit={(v) => set(fam.instances.map((x, j) => (j === k ? { ...x, location: { ...x.location, [a.name]: v } } : x)))}
              title={`${a.name} of ${inst.name}`}
            />
          ))}
          <button className="link" onClick={() => exportOne(inst)} title={`Export ${inst.name} as a static font, interpolated between the masters`}>
            Export
          </button>
          <button className="icon" onClick={() => set(fam.instances.filter((_, j) => j !== k))} title={`Remove ${inst.name}`} aria-label={`Remove instance ${inst.name}`}>
            <Trash2 aria-hidden="true" />
          </button>
        </div>
      ))}
      {note ? <p className="dock-hint">{note}</p> : null}
    </section>
  );
}

