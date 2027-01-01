import { useCallback, useEffect, useState } from "react";
import { engine, type ValidationReport } from "../engine";
import { unitLabel, useCheckSettings, validateOptions, type ProblemCheck } from "../problemChecks";
import { useApp, type OpenDoc } from "../store";
import { updateMetrics } from "../actions";
import { useDock } from "../dock/dockStore";
import { useKernTab } from "./KerningPanel";

/** Find problems: the checks chosen in the checks card, with their limits, and one-click fixes where a safe one exists. */
export default function ValidationView({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [checking, setChecking] = useState(false);
  const run = useApp((s) => s.run);
  const setHistory = useApp((s) => s.setHistory);
  const openGlyph = useApp((s) => s.openGlyph);
  const [checks, setChecks] = useState<ProblemCheck[] | null>(null);
  const [showChecks, setShowChecks] = useState(false);
  const settings = useCheckSettings();
  const options = checks ? validateOptions(checks, settings) : null;
  const optionsKey = options && !options.problem ? JSON.stringify([options.checks, options.limits]) : null;

  useEffect(() => {
    engine.problemChecks().then((r) => setChecks(r.checks)).catch(() => {});
  }, []);

  const check = useCallback(async () => {
    if (!optionsKey) return;
    const [only, limits] = JSON.parse(optionsKey) as [string[] | undefined, Record<string, number>];
    setChecking(true);
    try {
      setReport(await engine.validate(fontId, { checks: only, limits }));
    } finally {
      setChecking(false);
    }
  }, [fontId, optionsKey]);

  useEffect(() => {
    check().catch(() => {});
  }, [check, doc.changes]);

  // addExtrema and removeOverlap can leave fractional coordinates, so round after them.
  const opsFor = (problems: string[]) => {
    const ops = [...new Set(problems.map((p) => report?.fixes[p]).filter((op): op is string => !!op))];
    if (ops.some((op) => op === "addExtrema" || op === "removeOverlap") && !ops.includes("round")) ops.push("round");
    return ops;
  };

  const fix = async (names: string[], ops: string[]) => {
    if (!names.length || !ops.length) return;
    const r = await run("Fixing outlines", () => engine.fix(fontId, names, ops, report?.limits));
    if (r) setHistory(fontId, r.history);
  };

  const fixable = report?.glyphs.filter((g) => opsFor(g.problems).length) ?? [];
  const allOps = [...new Set(fixable.flatMap((g) => opsFor(g.problems)))];

  return (
    <section className="validation-view">
      <div className="overview-bar">
        <span className="count">
          {checking ? "Checking…" : report ? `${report.glyphs.length} glyph${report.glyphs.length === 1 ? "" : "s"} with problems` : ""}
        </span>
        <span className="spacer" />
        <button onClick={() => setShowChecks(!showChecks)} aria-expanded={showChecks} title="Choose the checks and their limits">
          Checks{settings.off.length ? ` (${settings.off.length} off)` : ""}…
        </button>
        <button onClick={check} disabled={checking || !optionsKey}>Check again</button>
        <button
          className="default"
          onClick={() => fix(fixable.map((g) => g.name), allOps)}
          disabled={!fixable.length}
          title="Remove overlaps, correct directions, add extrema and round, where those are the problems"
        >
          Fix all fixable ({fixable.length})
        </button>
      </div>
      <div className="validation-body">
        {showChecks && checks ? (
          <div className="check-card">
            {(["glyph", "font"] as const).map((scope) => (
              <fieldset key={scope}>
                <legend>{scope === "glyph" ? "Glyphs" : "Font"}</legend>
                {checks.filter((c) => c.scope === scope).map((c) => {
                  const on = !settings.off.includes(c.code);
                  return (
                    <div className="check-row" key={c.code}>
                      <label>
                        <input type="checkbox" checked={on} onChange={(e) => settings.toggle(c.code, e.target.checked)} />
                        {c.label}
                      </label>
                      {c.limit != null ? (
                        <span className="check-limit">
                          <input className="num" inputMode="decimal" aria-label={`${c.label} limit`} disabled={!on}
                            placeholder={String(c.limit)} value={settings.limits[c.code] ?? ""}
                            onChange={(e) => settings.setLimit(c.code, e.target.value)} />
                          {unitLabel(c.unit)}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </fieldset>
            ))}
            <div className="check-foot">
              <span className={options?.problem ? "dialog-warning" : "hint-inline"}>
                {options?.problem ?? "Checks left on run every time the font changes. Empty limits use the value shown."}
              </span>
              <button onClick={settings.reset} disabled={!settings.off.length && !Object.values(settings.limits).some((v) => v.trim())}>
                Turn all on, default limits
              </button>
            </div>
          </div>
        ) : null}
        {report?.font.length ? (
          <ul className="font-issues">
            {report.font.map((i) => (
              <li key={i.code} className={i.level}>
                <span className="level">{i.level === "error" ? "Error" : i.level === "warning" ? "Warning" : "Note"}</span>
                {i.message}
                {i.pairs?.length ? (
                  <button
                    className="link issue-action"
                    onClick={() => {
                      useKernTab.getState().setTab("pairs");
                      useDock.getState().reveal("kerning", true);
                    }}
                  >
                    Show kerning pairs
                  </button>
                ) : null}
                {i.code.startsWith("kernUngrouped") ? (
                  <button
                    className="link issue-action"
                    onClick={() => {
                      useKernTab.getState().setTab("groups");
                      useDock.getState().reveal("kerning", true);
                    }}
                  >
                    Show groups
                  </button>
                ) : null}
                {i.code === "kernMissingGlyph" && i.pairs?.length ? (
                  <button
                    className="link issue-action"
                    onClick={async () => {
                      const pairs = i.pairs!.map((p) => ({ left: p.split(" ")[0], right: p.split(" ")[1] }));
                      const r = await run("Removing kerning pairs", () => engine.removeKerning(fontId, pairs));
                      if (r) setHistory(fontId, r.history);
                    }}
                  >
                    Remove these pairs
                  </button>
                ) : null}
                {i.code === "metricsKeysStale" ? (
                  <button className="link issue-action" onClick={() => updateMetrics()}>
                    Update metrics
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {report && report.glyphs.length === 0 ? (
          <p className="all-clear">{settings.off.length ? "No problems found by the checks that are on." : "No outline problems found."}</p>
        ) : null}
        {report && report.glyphs.length > 0 ? (
          <table className="problem-table">
            <thead>
              <tr>
                <th>Glyph</th>
                <th>Problems</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {report.glyphs.map((g) => {
                const ops = opsFor(g.problems);
                return (
                  <tr key={g.name}>
                    <td>
                      <button className="link" onClick={() => openGlyph(g.name)} title="Open in the glyph editor">{g.name}</button>
                    </td>
                    <td>{g.problems.map((p) => report.labels[p] ?? p).join(", ")}</td>
                    <td className="actions">
                      {ops.length ? <button onClick={() => fix([g.name], ops)}>Fix</button> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : null}
      </div>
    </section>
  );
}
