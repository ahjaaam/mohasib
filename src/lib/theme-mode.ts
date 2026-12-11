"use client";

import { useSyncExternalStore } from "react";

type ThemeMode = "light" | "dark";
let sessionMode: ThemeMode | undefined;

function subscribe(onChange: () => void) {
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  systemTheme.addEventListener("change", onChange);
  window.addEventListener("mohasib:theme", onChange);
  window.addEventListener("storage", onChange);
  return () => {
    systemTheme.removeEventListener("change", onChange);
    window.removeEventListener("mohasib:theme", onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getMode() {
  if (sessionMode) return sessionMode;
  try {
    const stored = localStorage.getItem("mohasib-theme");
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // The in-page toggle still works when storage is unavailable.
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function setThemeMode(mode: ThemeMode) {
  try {
    localStorage.setItem("mohasib-theme", mode);
    sessionMode = undefined;
  } catch {
    sessionMode = mode;
  }
  window.dispatchEvent(new Event("mohasib:theme"));
}

export function useThemeMode() {
  return useSyncExternalStore<"system" | ThemeMode>(subscribe, getMode, () => "system");
}
