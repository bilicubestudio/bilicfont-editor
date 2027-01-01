import { create } from "zustand";
import { usePrefs } from "./prefs";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type UpdatePhase = "idle" | "checking" | "current" | "available" | "downloading" | "installing" | "error";

interface UpdaterState {
  appVersion: string;
  phase: UpdatePhase;
  update: Update | null;
  downloaded: number;
  total: number | null;
  error: string | null;
  dialogOpen: boolean;
  setDialog: (open: boolean) => void;
  checkNow: (manual: boolean) => Promise<void>;
  install: () => Promise<void>;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const useUpdater = create<UpdaterState>((set, get) => ({
  appVersion: "",
  phase: "idle",
  update: null,
  downloaded: 0,
  total: null,
  error: null,
  dialogOpen: false,
  setDialog: (open) => set({ dialogOpen: open }),

  checkNow: async (manual) => {
    if (get().phase === "checking" || get().phase === "downloading" || get().phase === "installing") return;
    set({ phase: "checking", error: null, ...(manual ? { dialogOpen: true } : {}) });
    try {
      const update = await check();
      set({ update, phase: update ? "available" : "current" });
    } catch (err) {
      // A failed background check stays quiet; the dialog shows it when the user asked.
      set({ phase: manual ? "error" : "idle", error: message(err) });
    }
  },

  install: async () => {
    const update = get().update;
    if (!update) return;
    set({ phase: "downloading", downloaded: 0, total: null, error: null });
    try {
      await update.download((e) => {
        if (e.event === "Started") set({ total: e.data.contentLength ?? null });
        if (e.event === "Progress") set((s) => ({ downloaded: s.downloaded + e.data.chunkLength }));
      });
      set({ phase: "installing" });
      // The installer replaces the engine's files, so stop it first.
      await invoke("engine_shutdown");
      await update.install();
      await relaunch(); // Windows exits during install; macOS and Linux restart here
    } catch (err) {
      set({ phase: "error", error: message(err) });
    }
  },
}));

/** Read the app version, then look for an update shortly after start (installed builds only). */
export function startUpdateChecks() {
  getVersion()
    .then((v) => useUpdater.setState({ appVersion: v }))
    .catch(() => {});
  if (import.meta.env.DEV || !usePrefs.getState().checkUpdates) return;
  window.setTimeout(() => useUpdater.getState().checkNow(false), 8000);
}
