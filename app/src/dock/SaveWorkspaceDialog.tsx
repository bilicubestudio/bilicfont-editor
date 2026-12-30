// Names the current panel arrangement and saves it as a workspace, listed in the Window menu.
import { useEffect, useRef, useState } from "react";
import { useDock } from "./dockStore";
import { BUILTIN_WORKSPACES } from "./layout";

export default function SaveWorkspaceDialog() {
  const open = useDock((s) => s.savingWorkspace);
  const workspaces = useDock((s) => s.workspaces);
  const current = useDock((s) => s.workspace);
  const [name, setName] = useState("");
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      // Start from the chosen workspace's name when it is one of the user's, so saving again updates it.
      setName(workspaces.some((w) => w.name === current) ? current : "");
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, workspaces, current]);

  const trimmed = name.trim();
  const builtin = BUILTIN_WORKSPACES.some((w) => w.name.toLowerCase() === trimmed.toLowerCase());
  const replaces = workspaces.find((w) => w.name.toLowerCase() === trimmed.toLowerCase());
  const close = () => useDock.getState().setSavingWorkspace(false);

  return (
    <dialog ref={ref} className="dialog" onClose={close} aria-labelledby="ws-title">
      <h2 id="ws-title">Save workspace</h2>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!trimmed || builtin) return;
          useDock.getState().saveWorkspace(trimmed);
          close();
        }}
      >
        <label className="field">
          <span>Name</span>
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus spellCheck={false} />
        </label>
        <p className="dock-hint">
          {builtin
            ? `${trimmed} comes with the app and can't be replaced; choose another name.`
            : replaces
              ? `Replaces the saved workspace ${replaces.name}.`
              : "Saves which panels are shown, how they are grouped, folded and floating, and the icon mode."}
        </p>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="default" disabled={!trimmed || builtin}>Save</button>
        </div>
      </form>
    </dialog>
  );
}
