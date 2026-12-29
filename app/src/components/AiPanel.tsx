import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { engine, type AgentItem, type AgentStatus, type GlyphDiff } from "../engine";
import { useAgent, useThread } from "../agentStore";
import { useApp, type OpenDoc } from "../store";

const ROLE_LABEL: Record<string, string> = {
  user: "You",
  orchestrator: "Lead designer",
  designer: "Designer",
  critic: "Critic",
  system: "",
};

// -- tiny, safe markdown: paragraphs, lists, **bold**, `code` -----------------------------------

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    out.push(tok.startsWith("**") ? <strong key={k++}>{tok.slice(2, -2)}</strong> : <code key={k++}>{tok.slice(1, -1)}</code>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/).filter((b) => b.trim());
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*[-*] /.test(l))) {
          return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*] /, ""))}</li>)}</ul>;
        }
        if (lines.every((l) => /^\s*\d+[.)] /.test(l))) {
          return <ol key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*\d+[.)] /, ""))}</li>)}</ol>;
        }
        if (/^#{1,6} /.test(lines[0])) {
          return (
            <p key={i}>
              <strong>{inline(lines[0].replace(/^#+ /, ""))}</strong>
              {lines.slice(1).map((l, j) => <Fragment key={j}><br />{inline(l)}</Fragment>)}
            </p>
          );
        }
        return <p key={i}>{lines.map((l, j) => <Fragment key={j}>{j ? <br /> : null}{inline(l)}</Fragment>)}</p>;
      })}
    </>
  );
}

// -- critic verdicts arrive as JSON ----------------------------------------------------------

interface Verdict {
  verdict: string;
  score?: number;
  issues?: { glyph?: string; severity?: string; problem?: string; fix?: string }[];
  praise?: string;
}

function parseVerdict(text: string): Verdict | null {
  const body = text.trim().replace(/^```(?:json)?\s*/, "").replace(/```$/, "").trim();
  if (!body.startsWith("{")) return null;
  try {
    const v = JSON.parse(body);
    return v && typeof v.verdict === "string" ? v : null;
  } catch {
    return null;
  }
}

function VerdictView({ v }: { v: Verdict }) {
  return (
    <div className="verdict">
      <p>
        <span className={`verdict-tag ${v.verdict === "pass" ? "pass" : "revise"}`}>{v.verdict === "pass" ? "Passes" : "Needs revision"}</span>
        {typeof v.score === "number" ? <span className="muted"> QA score {v.score}</span> : null}
      </p>
      {v.issues?.length ? (
        <ul className="issues">
          {v.issues.map((it, i) => (
            <li key={i} className={it.severity}>
              <strong>{it.glyph ?? "font"}</strong> {it.problem}
              {it.fix ? <div className="fix">Fix: {it.fix}</div> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {v.praise ? <p className="muted">{v.praise}</p> : null}
    </div>
  );
}

// -- approval card ---------------------------------------------------------------------------------

function DiffCell({ diff, ascent, descent }: { diff: GlyphDiff; ascent: number; descent: number }) {
  const width = Math.max(diff.before?.width ?? 0, diff.after?.width ?? 0, ascent * 0.3);
  const pad = (ascent + descent) * 0.06;
  const box = `${-pad} ${-(ascent + pad)} ${width + pad * 2} ${ascent + descent + pad * 2}`;
  const state = !diff.before ? "new" : !diff.after ? "removed" : null;
  return (
    <figure className="diff-cell" title={state ? `${diff.name} (${state})` : diff.name}>
      <svg viewBox={box} aria-hidden="true">
        <g transform="scale(1,-1)">
          <line className="base" x1={-pad} x2={width + pad} y1={0} y2={0} />
          {diff.after ? <path className="after" d={diff.after.d} /> : null}
          {diff.before ? <path className="before" d={diff.before.d} /> : null}
        </g>
      </svg>
      <figcaption>{diff.name}{state ? <span className="muted"> {state}</span> : null}</figcaption>
    </figure>
  );
}

function fmt(v: unknown): string {
  if (typeof v === "number") return String(Math.round(v * 1000) / 1000);
  if (v === undefined || v === null) return "none";
  return String(v);
}

function Approval({ item, fontId }: { item: AgentItem; fontId: string }) {
  const [proof, setProof] = useState<"after" | "before">("after");
  const [lock, setLock] = useState(true);
  const [revising, setRevising] = useState(false);
  const [note, setNote] = useState("");
  const run = useApp((s) => s.run);
  const pending = item.status === "pending";
  const m = item.metrics ?? { ascent: 800, descent: 200, em: 1000 };
  const respond = (decision: "approve" | "revise" | "discard") =>
    run(decision === "approve" ? "Approving" : decision === "discard" ? "Discarding the stage" : "Sending changes", () =>
      engine.agentRespond(fontId, decision, note.trim() || undefined, lock),
    );
  const img = proof === "after" ? item.afterProof : item.beforeProof;
  const changed = item.changedNames?.length ?? 0;

  return (
    <section className={`approval ${item.status}`} aria-label={`Review of ${item.stageLabel}`}>
      <header>
        <h3>Review {item.stageLabel?.toLowerCase()}</h3>
        {item.qa ? <span className={`qa-score${item.qa.score < 95 ? " low" : ""}`}>QA {item.qa.score}</span> : null}
      </header>
      {item.summary ? <div className="md"><Markdown text={item.summary} /></div> : null}

      {item.specChanges?.length ? (
        <table className="spec-changes">
          <caption>Design Spec changes</caption>
          <tbody>
            {item.specChanges.map((c) => (
              <tr key={c.key}><th>{c.key}</th><td>{fmt(c.before)}</td><td aria-hidden="true">to</td><td>{fmt(c.after)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {changed ? (
        <>
          <p className="muted small">
            {changed} glyph{changed === 1 ? "" : "s"} changed. Dashed outline before, filled after.
          </p>
          <div className="diff-grid">
            {item.diffs?.map((d) => <DiffCell key={d.name} diff={d} ascent={m.ascent} descent={m.descent} />)}
          </div>
          {item.more ? <p className="muted small">And {item.more} more.</p> : null}
        </>
      ) : (
        <p className="muted small">No glyph outlines changed in this stage.</p>
      )}

      {item.afterProof || item.beforeProof ? (
        <div className="approval-proof">
          <div className="segmented" role="tablist" aria-label="Proof">
            <button className={proof === "after" ? "on" : ""} onClick={() => setProof("after")} disabled={!item.afterProof}>After</button>
            <button className={proof === "before" ? "on" : ""} onClick={() => setProof("before")} disabled={!item.beforeProof}>Before</button>
          </div>
          {img ? <img src={`data:image/png;base64,${img}`} alt={`Proof ${proof} this stage`} /> : <p className="muted small">No proof before this stage: the glyphs did not exist yet.</p>}
        </div>
      ) : null}

      {pending ? (
        revising ? (
          <div className="revise">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What should change? For example: the a feels narrow, make the bowl rounder."
              rows={3}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && note.trim()) respond("revise");
              }}
            />
            <div className="approval-actions">
              <button className="default" disabled={!note.trim()} onClick={() => respond("revise")}>Send changes</button>
              <button onClick={() => setRevising(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="approval-actions">
            <button className="default" onClick={() => respond("approve")}>Approve</button>
            <button onClick={() => setRevising(true)}>Request changes</button>
            <button className="danger" onClick={() => respond("discard")} title="Restore the font to how it was when this stage began (undoable)">
              Discard stage
            </button>
            {item.locks ? (
              <label className="bar-check lock">
                <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
                Lock approved glyphs
              </label>
            ) : null}
          </div>
        )
      ) : (
        <p className={`resolution ${item.status}`}>
          {item.status === "approved"
            ? `Approved.${item.locked?.length ? ` Locked ${item.locked.length} glyph${item.locked.length === 1 ? "" : "s"}.` : ""}`
            : item.status === "revise"
              ? "You asked for changes."
              : "Discarded. The font was restored to the start of the stage; Undo brings the changes back."}
        </p>
      )}
    </section>
  );
}

// -- transcript ------------------------------------------------------------------------------------

function ToolGroup({ items }: { items: AgentItem[] }) {
  const running = items.some((i) => i.ok === null || i.ok === undefined);
  const failed = items.filter((i) => i.ok === false).length;
  const who = ROLE_LABEL[items[0].role] || "Agent";
  return (
    <details className="tool-group">
      <summary>
        {who} {running ? "is working" : "used"} {items.length} tool{items.length === 1 ? "" : "s"}
        {failed ? <span className="fail"> ({failed} failed)</span> : null}
        {running ? <span className="spinner" aria-hidden="true" /> : null}
      </summary>
      <ol>
        {items.map((t) => (
          <li key={t.id} className={t.ok === false ? "fail" : ""}>
            <span className="tool-name">{t.name}</span>
            {t.detail ? <span className="muted"> {t.detail}</span> : null}
            {t.input && t.input !== "{}" ? <div className="tool-input">{t.input}</div> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

function Entry({ item, fontId }: { item: AgentItem; fontId: string }) {
  if (item.kind === "approval") return <Approval item={item} fontId={fontId} />;
  if (item.kind === "stage") return <div className="stage-rule"><span>{item.label}</span></div>;
  if (item.kind === "error") return <p className="ai-error">{item.text}</p>;
  if (item.kind === "notice") return <p className="ai-notice">{item.text}</p>;
  if (item.kind === "handoff") {
    return (
      <details className="handoff">
        <summary>
          {item.role === "critic" ? "Asked the critic to check" : "Briefed the designer"}
        </summary>
        <div className="md"><Markdown text={item.text ?? ""} /></div>
      </details>
    );
  }
  const verdict = item.role === "critic" && !item.streaming ? parseVerdict(item.text ?? "") : null;
  return (
    <div className={`entry ${item.role}`}>
      <div className="who">{ROLE_LABEL[item.role]}</div>
      <div className="md">
        {verdict ? <VerdictView v={verdict} /> : <Markdown text={item.text ?? ""} />}
        {item.streaming ? <span className="caret" aria-hidden="true" /> : null}
      </div>
    </div>
  );
}

function Transcript({ items, fontId }: { items: AgentItem[]; fontId: string }) {
  const out: ReactNode[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === "tool") {
      const group = [it];
      while (i + 1 < items.length && items[i + 1].kind === "tool" && items[i + 1].role === it.role) group.push(items[++i]);
      out.push(<ToolGroup key={it.id} items={group} />);
    } else {
      out.push(<Entry key={it.id} item={it} fontId={fontId} />);
    }
  }
  return <>{out}</>;
}

// -- setup and settings ---------------------------------------------------------------------------

function KeySetup({ onSaved }: { onSaved: (s: AgentStatus) => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    try {
      onSaved(await engine.aiSetKey(key.trim()));
      setKey("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="ai-setup">
      <h3>Connect to Claude</h3>
      <p>
        The AI designer works with Claude through the Anthropic API. Paste an API key from the Claude Console. It is
        kept in your system's keychain, not in fonts or settings files.
      </p>
      <input
        type="password"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && key.trim() && save()}
        placeholder="sk-ant-..."
        aria-label="Anthropic API key"
        autoComplete="off"
        spellCheck={false}
      />
      <button className="default" disabled={!key.trim()} onClick={save}>Save key</button>
      {error ? <p className="ai-error">{error}</p> : null}
      <p className="hint">Usage is billed to the Anthropic account the key belongs to.</p>
    </div>
  );
}

function Settings({ status, onChange }: { status: AgentStatus; onChange: (s: AgentStatus) => void }) {
  const run = useApp((s) => s.run);
  const [replacing, setReplacing] = useState(false);
  const configure = (change: { model?: string; effort?: string }) =>
    run("Saving AI settings", () => engine.agentConfigure(change)).then((s) => s && onChange(s));
  return (
    <div className="ai-settings">
      <label>
        <span>Model</span>
        <select className="bar-select" value={status.model} onChange={(e) => configure({ model: e.target.value })}>
          {status.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <label>
        <span>Effort</span>
        <select className="bar-select" value={status.effort} onChange={(e) => configure({ effort: e.target.value })}>
          {status.efforts.map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </label>
      <p className="hint">
        Higher effort thinks longer and uses more tokens. Claude Opus 5.6 needs an organization that allows 30-day data
        retention; Sonnet 5.6 is faster and cheaper. If Claude declines a request, it is retried on a fallback model.
      </p>
      <div className="key-row">
        <span>{status.hasKey ? (status.keySource === "environment" ? "Key from ANTHROPIC_API_KEY" : "Key stored in the keychain") : "No key"}</span>
        <span className="spacer" />
        {status.keySource !== "environment" ? (
          <>
            <button onClick={() => setReplacing(!replacing)}>{status.hasKey ? "Replace" : "Add key"}</button>
            {status.hasKey ? (
              <button onClick={() => run("Removing the key", () => engine.aiSetKey(null)).then((s) => s && onChange(s))}>Remove</button>
            ) : null}
          </>
        ) : null}
      </div>
      {replacing ? <KeySetup onSaved={(s) => { onChange(s); setReplacing(false); }} /> : null}
    </div>
  );
}

function Stepper({ stages, current }: { stages: AgentStatus["stages"]; current: string | null }) {
  const at = stages.findIndex((s) => s.id === current);
  return (
    <ol className="stepper" aria-label="Stages">
      {stages.map((s, i) => (
        <li key={s.id} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          {s.label}
        </li>
      ))}
    </ol>
  );
}

function tokens(n?: number): string {
  if (!n) return "0";
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : String(n);
}

// -- panel -------------------------------------------------------------------------------------------

export default function AiPanel({ doc }: { doc: OpenDoc }) {
  const fontId = doc.summary.id;
  const thread = useThread(fontId);
  const status = useAgent((s) => s.status);
  const setStatus = useAgent((s) => s.setStatus);
  const refreshStatus = useAgent((s) => s.refreshStatus);
  const load = useAgent((s) => s.load);
  const setPanel = useApp((s) => s.setAiPanel);
  const run = useApp((s) => s.run);
  const [text, setText] = useState("");
  const [settings, setSettings] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);
  useEffect(() => {
    load(fontId).catch(() => {});
  }, [fontId, load]);

  const conv = thread.conversation;
  const state = conv?.state ?? "idle";
  const busy = state === "running";
  const awaiting = state === "awaiting";

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [thread.items]);

  const send = async () => {
    const msg = text.trim();
    if (!msg || busy) return;
    setText("");
    const ok = await run("Sending to the AI designer", () => engine.agentSend(fontId, msg));
    if (ok === undefined) setText(msg);
  };

  const ready = status && (status.hasKey || status.scripted) && status.sdk !== false;
  const usage = conv?.usage ?? {};
  const modelLabel = status?.models.find((m) => m.id === status.model)?.label ?? status?.model ?? "";

  return (
    <aside className="ai-panel" aria-label="AI designer">
      <div className="panel-head ai-head">
        <span className="title">AI designer</span>
        <span className="ai-model">{status?.scripted ? "Scripted test model" : modelLabel}</span>
        <span className="spacer" />
        <button onClick={() => setSettings(!settings)} aria-pressed={settings} title="Model, effort and API key">Settings</button>
        <button
          onClick={() => run("Starting over", () => engine.agentReset(fontId))}
          disabled={busy || thread.items.length === 0}
          title="Forget this conversation and start over (the font keeps its changes)"
        >
          New
        </button>
        <button className="close" onClick={() => setPanel(false)} aria-label="Close the AI designer" title="Close">×</button>
      </div>
      {settings && status ? <Settings status={status} onChange={setStatus} /> : null}
      {status ? <Stepper stages={status.stages} current={conv?.stage ?? null} /> : null}

      {status && !status.sdk && !status.scripted ? (
        <p className="ai-error pad">The engine's Python has no Anthropic SDK. Install it with pip install anthropic, then restart the engine.</p>
      ) : status && !ready ? (
        <KeySetup onSaved={setStatus} />
      ) : (
        <div
          className="ai-transcript"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
        >
          {thread.items.length === 0 ? (
            <div className="ai-empty">
              <p>
                Describe the font you want and the AI designer takes it through the stages above: brief, Design Spec,
                control glyphs, lowercase, uppercase and spacing. You review each stage before it moves on.
              </p>
              <p className="muted">
                For example: a geometric sans for a coffee roaster's packaging, friendly but precise, regular weight.
              </p>
            </div>
          ) : (
            <Transcript items={thread.items} fontId={fontId} />
          )}
        </div>
      )}

      {ready ? (
        <div className="composer">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder={
              awaiting ? "Approve the review above, or describe the changes you want" : thread.items.length ? "Reply to the designer" : "Describe your font"
            }
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                send();
              }
            }}
            aria-label="Message to the AI designer"
          />
          <div className="composer-bar">
            <span className="muted small">
              {busy ? "Working" : awaiting ? "Waiting for your review" : "Ctrl+Enter to send"}
              {usage.input || usage.output ? `, ${tokens((usage.input ?? 0) + (usage.cacheRead ?? 0))} tokens in, ${tokens(usage.output)} out` : ""}
            </span>
            <span className="spacer" />
            {busy ? (
              <button onClick={() => run("Stopping", () => engine.agentStop(fontId))}>Stop</button>
            ) : (
              <button className="default" onClick={send} disabled={!text.trim()}>Send</button>
            )}
          </div>
        </div>
      ) : null}
    </aside>
  );
}
