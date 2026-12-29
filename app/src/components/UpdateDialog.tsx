import { useEffect, useRef } from "react";
import { useApp } from "../store";
import { useUpdater } from "../updater";

function megabytes(n: number) {
  return `${(n / 2 ** 20).toFixed(1)} MB`;
}

/** Shows the available update, its release notes and download progress, and installs it. */
export default function UpdateDialog() {
  const open = useUpdater((s) => s.dialogOpen);
  const setDialog = useUpdater((s) => s.setDialog);
  const { phase, update, appVersion, downloaded, total, error, install, checkNow } = useUpdater();
  const unsaved = useApp((s) =>
    s.order.filter((id) => s.docs[id]?.summary.dirty).map((id) => s.docs[id].summary.familyName).join(", "),
  );
  const ref = useRef<HTMLDialogElement>(null);
  const busy = phase === "downloading" || phase === "installing";

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="dialog update-dialog"
      onClose={() => setDialog(false)}
      onCancel={(e) => busy && e.preventDefault()}
      aria-labelledby="update-title"
    >
      <h2 id="update-title">
        {update && phase !== "current" ? `BilicFont Editor ${update.version}` : "Software update"}
      </h2>

      {phase === "checking" ? <p>Looking for a newer version…</p> : null}
      {phase === "current" ? <p>BilicFont Editor {appVersion} is the latest version.</p> : null}
      {phase === "error" ? (
        <p className="dialog-warning">
          {update ? "The update could not be installed: " : "Could not check for updates: "}
          {error}
        </p>
      ) : null}

      {update && (phase === "available" || busy || (phase === "error" && update)) ? (
        <>
          <p>
            You have version {appVersion}.
            {update.date ? ` Version ${update.version} was released on ${new Date(update.date).toLocaleDateString()}.` : ""}
          </p>
          {update.body ? <pre className="update-notes">{update.body}</pre> : null}
          {unsaved.length && !busy ? (
            <p className="dialog-warning">
              Save your changes first: the app restarts to finish the update, and unsaved changes in{" "}
              {unsaved} would be lost.
            </p>
          ) : null}
          {phase === "downloading" ? (
            <div className="update-progress">
              <progress value={downloaded} max={total ?? undefined} />
              <span>{total ? `${megabytes(downloaded)} of ${megabytes(total)}` : megabytes(downloaded)}</span>
            </div>
          ) : null}
          {phase === "installing" ? <p>Installing. The app restarts when it is done.</p> : null}
        </>
      ) : null}

      <div className="dialog-buttons">
        {phase === "error" && !update ? <button onClick={() => checkNow(true)}>Try again</button> : null}
        <button onClick={() => setDialog(false)} disabled={busy}>
          {update && phase === "available" ? "Later" : "Close"}
        </button>
        {update && (phase === "available" || phase === "error") ? (
          <button className="default" onClick={install} disabled={unsaved.length > 0}>
            Install and restart
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
