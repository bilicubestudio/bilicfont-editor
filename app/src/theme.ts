// Appearance: light by default, dark when the user picks it. Remembered between sessions.

import { getCurrentWindow } from "@tauri-apps/api/window";

export type Theme = "light" | "dark";
const KEY = "bilicfont.theme";

export function loadTheme(): Theme {
  return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(KEY, theme);
  // Keep the native title bar in step with the page.
  getCurrentWindow().setTheme(theme).catch(() => {});
}
