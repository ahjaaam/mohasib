"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Attempt = { id: string; token: string; revision: number };
const STORAGE_KEY = "mohasib.onboarding-attempt.v1";

export function useOnboardingProgress(snapshot: string, enabled: boolean) {
  const attempt = useRef<Attempt | null>(null);
  const latest = useRef(snapshot);
  const finished = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const getAttempt = useCallback(() => {
    if (attempt.current) return attempt.current;
    try {
      const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null");
      if (stored && /^[0-9a-f-]{36}$/.test(stored.id) && /^[0-9a-f-]{36}$/.test(stored.token) && Number.isSafeInteger(stored.revision)) attempt.current = stored;
    } catch { /* Storage may be unavailable; this attempt still works in memory. */ }
    attempt.current ??= { id: crypto.randomUUID(), token: crypto.randomUUID(), revision: 0 };
    return attempt.current;
  }, []);

  const payload = useCallback((completed = false) => {
    const profile = JSON.parse(latest.current);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) return null;
    const current = getAttempt();
    current.revision += 1;
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch { /* In-memory fallback. */ }
    return { ...profile, ...current, completed };
  }, [getAttempt]);

  const save = useCallback(async (completed = false) => {
    if (finished.current && !completed) return;
    if (completed) finished.current = true;
    const body = payload(completed);
    if (!body) return;
    try {
      const response = await fetch("/api/onboarding/progress", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(4000),
      });
      setSaveFailed(!response.ok);
      if (response.ok && completed) {
        try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* No storage. */ }

      }
    } catch { setSaveFailed(true); }
  }, [payload]);

  useEffect(() => {
    latest.current = snapshot;
    if (!enabled || finished.current) return;
    const timeout = setTimeout(() => { void save(); }, 800);
    return () => clearTimeout(timeout);
  }, [snapshot, enabled, save]);

  useEffect(() => {
    if (!enabled || finished.current) return;
    const flush = () => {
      if (finished.current) return;
      const body = payload();
      if (body) navigator.sendBeacon("/api/onboarding/progress", new Blob([JSON.stringify(body)], { type: "application/json" }));
    };
    const hidden = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [enabled, payload]);

  return { saveProgress: save, saveFailed, getAttempt };
}
