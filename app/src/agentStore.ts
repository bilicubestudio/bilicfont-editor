// The AI designer's transcripts, one per font, kept in step with the engine's agent.* events.

import { create } from "zustand";
import { engine, type AgentConversation, type AgentItem, type AgentStatus, type EngineEvent } from "./engine";

export interface Thread {
  items: AgentItem[];
  conversation: AgentConversation | null;
}

interface AgentState {
  threads: Record<string, Thread>;
  status: AgentStatus | null;
  setStatus: (status: AgentStatus) => void;
  refreshStatus: () => Promise<void>;
  load: (fontId: string) => Promise<void>;
  apply: (e: EngineEvent) => void;
  drop: (fontId: string) => void;
}

const EMPTY: Thread = { items: [], conversation: null };

export const useAgent = create<AgentState>((set, get) => ({
  threads: {},
  status: null,
  setStatus: (status) => set({ status }),
  refreshStatus: async () => {
    try {
      set({ status: await engine.agentStatus() });
    } catch {
      /* the engine is down; the banner says so */
    }
  },
  load: async (fontId) => {
    const t = await engine.agentTranscript(fontId);
    set((s) => ({ threads: { ...s.threads, [fontId]: { items: t.items, conversation: t.conversation } } }));
  },
  drop: (fontId) =>
    set((s) => {
      const { [fontId]: _gone, ...threads } = s.threads;
      return { threads };
    }),
  apply: (e) => {
    if (!("fontId" in e) || !e.type.startsWith("agent.")) return;
    const fontId = e.fontId;
    const thread = get().threads[fontId] ?? EMPTY;
    let next: Thread | null = null;
    if (e.type === "agent.item") {
      next = { ...thread, items: [...thread.items, e.item] };
    } else if (e.type === "agent.delta") {
      next = {
        ...thread,
        items: thread.items.map((it) => (it.id === e.itemId ? { ...it, text: (it.text ?? "") + e.text } : it)),
      };
    } else if (e.type === "agent.itemUpdate") {
      next = { ...thread, items: thread.items.map((it) => (it.id === e.itemId ? { ...it, ...e.changes } : it)) };
    } else if (e.type === "agent.state") {
      // A reset arrives as a fresh idle conversation with nothing in it.
      const fresh = e.conversation.state === "idle" && !e.conversation.stage && !e.conversation.usage?.output
        && !e.conversation.model;
      next = fresh ? { items: [], conversation: e.conversation } : { ...thread, conversation: e.conversation };
    }
    if (next) set((s) => ({ threads: { ...s.threads, [fontId]: next! } }));
  },
}));

export const useThread = (fontId: string): Thread => useAgent((s) => s.threads[fontId] ?? EMPTY);
