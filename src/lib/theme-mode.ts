"use client";

import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  window.addEventListener("mohasib:theme", onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("mohasib:theme", onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getMode() {
  try {
    const stored = localStorage.getItem("mohasib-theme");
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // The in-page toggle still works when storage is unavailable.
  }
  const current = document.documentElement.dataset.theme;
  if (current === "light" || current === "dark") return current;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function useThemeMode() {
  return useSyncExternalStore<"system" | "light" | "dark">(subscribe, getMode, () => "system");
}
