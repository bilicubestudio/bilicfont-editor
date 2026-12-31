// The text in the Metrics view, shared so other places (the kerning list) can show a pair there.
import { create } from "zustand";

const KEY = "bilicfont.metricsText";

interface MetricsText {
  text: string;
  setText: (text: string) => void;
}

export const useMetricsText = create<MetricsText>((set) => ({
  text: localStorage.getItem(KEY) ?? "HOHOH nonon",
  setText: (text) => {
    localStorage.setItem(KEY, text);
    set({ text });
  },
}));
