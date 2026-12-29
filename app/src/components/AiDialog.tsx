import { useEffect, useRef, useState } from "react";
import { engine, type McpStatus } from "../engine";
import { useApp } from "../store";

const SERVER_NAME = "bilicfont-editor";

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? "Copied" : label}
    </button>
  );
}

/** Turn the MCP endpoint on or off and show how to connect Claude Code, Claude Desktop and other MCP apps. */
export default function AiDialog() {
  const open = useApp((s) => s.aiOpen);
  const setOpen = useApp((s) => s.setAiOpen);
  const setAiRunning = useApp((s) => s.setAiRunning);
  const run = useApp((s) => s.run);
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [port, setPort] = useState("");
  const ref = useRef<HTMLDialogElement>(null);

  const apply = (s: McpStatus | undefined) => {
    if (!s) return;
    setStatus(s);
    setPort(String(s.port));
    setAiRunning(s.running);
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setShowToken(false);
      d.showModal();
      engine.mcpStatus().then(apply).catch(() => setStatus(null));
    }
    if (!open && d.open) d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const configure = (enabled: boolean, newPort?: number) =>
    run(enabled ? "Starting AI access" : "Stopping AI access", () => engine.mcpConfigure(enabled, newPort)).then(apply);

  const commitPort = () => {
    const n = Number(port);
    if (!status || n === status.port) return;
    if (Number.isInteger(n) && n >= 1024 && n <= 65535) configure(status.enabled, n);
    else setPort(String(status.port));
  };

  const token = status?.token ?? "";
  const claudeCode = status
    ? `claude mcp add --transport http ${SERVER_NAME} ${status.url} --header "Authorization: Bearer ${token}"`
    : "";
  const desktopConfig = status
    ? JSON.stringify({ mcpServers: { [SERVER_NAME]: status.stdio } }, null, 2)
    : "";

  return (
    <dialog ref={ref} className="dialog ai-dialog" onClose={() => setOpen(false)} aria-labelledby="ai-title">
      <h2 id="ai-title">Connect an AI app</h2>
      <p>
        AI apps on this computer, such as Claude Code or Claude Desktop, can open, design and check fonts in this window
        through MCP. Their changes appear here as they happen, and Undo reverts them.
      </p>
      {status ? (
        <>
          <label className="bar-check">
            <input type="checkbox" checked={status.enabled} onChange={(e) => configure(e.target.checked)} />
            Allow AI apps to connect
          </label>
          {status.enabled ? (
            status.running ? (
              <p className="ai-state on">Listening at <span className="path">{status.url}</span></p>
            ) : (
              <p className="dialog-warning">Not running: {status.error ?? "unknown error"}. Try another port.</p>
            )
          ) : (
            <p className="ai-state">Off. AI apps can still run their own copy of the engine, but they will not see this window.</p>
          )}

          {status.enabled ? (
            <>
              <section className="ai-section">
                <h3>Claude Code</h3>
                <p>Run this once in a terminal:</p>
                <pre className="snippet">{claudeCode}</pre>
                <div className="snippet-actions"><CopyButton text={claudeCode} label="Copy command" /></div>
              </section>
              <section className="ai-section">
                <h3>Claude Desktop and other MCP apps</h3>
                <p>
                  Add this server to the app's MCP settings (for Claude Desktop, <span className="path">claude_desktop_config.json</span>).
                  It works in this window while BilicFont Editor is open, and runs an engine of its own when it is not.
                </p>
                <pre className="snippet">{desktopConfig}</pre>
                <div className="snippet-actions"><CopyButton text={desktopConfig} label="Copy settings" /></div>
              </section>
              <section className="ai-section">
                <h3>Access</h3>
                <div className="ai-row">
                  <label htmlFor="ai-token">Token</label>
                  <input id="ai-token" className="token" readOnly type={showToken ? "text" : "password"} value={token} />
                  <button onClick={() => setShowToken(!showToken)}>{showToken ? "Hide" : "Show"}</button>
                  <CopyButton text={token} />
                </div>
                <div className="ai-row">
                  <label htmlFor="ai-port">Port</label>
                  <input
                    id="ai-port"
                    className="num"
                    inputMode="numeric"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    onBlur={commitPort}
                    onKeyDown={(e) => e.key === "Enter" && commitPort()}
                  />
                  <span className="spacer" />
                  <button onClick={() => run("Replacing token", () => engine.mcpNewToken()).then(apply)}>New token</button>
                </div>
                <p className="hint">
                  Programs on this computer that have the token can edit open fonts. A new token disconnects apps that use
                  the old one; copy the command again afterwards.
                </p>
              </section>
            </>
          ) : null}
        </>
      ) : (
        <p>Reading the connection settings…</p>
      )}
      <div className="dialog-buttons">
        <button className="default" onClick={() => setOpen(false)} autoFocus>Done</button>
      </div>
    </dialog>
  );
}
