// Runs autosave against the engine: the plan is in autosave.ts.
import { appLocalDataDir, join } from "@tauri-apps/api/path";
import { engine } from "./engine";
import { useApp } from "./store";
import { planAutosave, recoveryKey, useAutosave, type Backed } from "./autosave";

/** This run of the app: copies are named after it, so a new run never overwrites an old run's copies. */
const RUN = Date.now().toString(36);
let folder: Promise<string> | null = null;
export const recoveryFolder = () => (folder ??= appLocalDataDir().then((d) => join(d, "recovery")));

/** Open fonts that have a copy: font id → copy. Engine font ids start over when the engine restarts. */
let backed: Record<string, Backed> = {};
let busy: Promise<void> | null = null;

/** One autosave round now; rounds never overlap. */
export function autosaveNow(): Promise<void> {
  busy ??= round().finally(() => (busy = null));
  return busy;
}

async function round() {
  const { engineStatus, docs } = useApp.getState();
  if (engineStatus !== "ready") return;
  const dir = await recoveryFolder();
  const list = Object.values(docs).map((d) => ({ id: d.summary.id, dirty: d.summary.dirty, changes: d.changes }));
  const plan = planAutosave(list, backed);
  for (const id of plan.save) {
    const changes = useApp.getState().docs[id]?.changes ?? 0;
    const key = backed[id]?.key ?? recoveryKey(RUN, id);
    try {
      await engine.recoverySave(id, dir, key);
      backed[id] = { key, changes };
    } catch {
      // A failed copy is retried next round; the font itself is untouched.
    }
  }
  for (const id of plan.discard) await dropCopy(id);
}

/** Delete an open font's copy: it was saved, or closed on purpose. */
export async function dropCopy(fontId: string) {
  const b = backed[fontId];
  if (!b) return;
  delete backed[fontId];
  await engine.recoveryDiscard(await recoveryFolder(), b.key).catch(() => {});
}

/** When the engine (re)starts no font is open, so every copy in the folder is left from a crash: offer them. */
export async function checkRecovery() {
  backed = {};
  try {
    const copies = await engine.recoveryList(await recoveryFolder());
    useAutosave.getState().setOffered(copies);
  } catch {
    useAutosave.getState().setOffered([]);
  }
}

/** Reopen the chosen copies as unsaved fonts and delete the others. */
export async function settleRecovery(recover: string[], discard: string[]) {
  const dir = await recoveryFolder();
  useAutosave.getState().setOffered([]);
  const { run, addDoc } = useApp.getState();
  // A copy goes only once its font is open again: one that fails to open stays, offered again next time.
  const opened: string[] = [];
  for (const key of recover) {
    const ok = await run("Recovering", async () => {
      const summary = await engine.recoveryOpen(dir, key);
      await addDoc(summary);
      return true;
    });
    if (ok) opened.push(key);
  }
  for (const key of [...opened, ...discard]) await engine.recoveryDiscard(dir, key).catch(() => {});
  // The recovered fonts get fresh copies straight away, in case the app goes down again.
  if (recover.length) await autosaveNow();
}
