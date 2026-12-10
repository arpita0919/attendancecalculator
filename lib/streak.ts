"use client";

import { useSyncExternalStore } from "react";

/**
 * Attendance streak, fed by the Present / Absent buttons on the Dashboard.
 * Kept under its own localStorage key so the main AppState schema stays unchanged.
 */
export interface Streak {
  current: number;
  best: number;
  /** Most recent marks, newest last: 1 = present, 0 = absent. */
  history: (0 | 1)[];
}

const KEY = "aero-attendance:streak:v1";
const EMPTY: Streak = { current: 0, best: 0, history: [] };
const listeners = new Set<() => void>();
let cache: Streak | null = null;

function read(): Streak {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Streak>) : null;
    cache =
      v && Number.isFinite(v.current) && Number.isFinite(v.best) && Array.isArray(v.history)
        ? { current: Math.max(0, v.current!), best: Math.max(0, v.best!), history: v.history.filter((x) => x === 0 || x === 1).slice(-40) as (0 | 1)[] }
        : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache;
}

function write(next: Streak) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* in-memory only */
  }
  listeners.forEach((l) => l());
}

export function recordMark(present: boolean) {
  const s = read();
  const current = present ? s.current + 1 : 0;
  write({ current, best: Math.max(s.best, current), history: [...s.history, present ? 1 : 0].slice(-40) as (0 | 1)[] });
}

export function resetStreak() {
  write(EMPTY);
}

export function useStreak(): Streak {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => EMPTY,
  );
}

/** Streak achievement badges (art names) earned so far. */
export function streakBadges(s: Streak): { art: "star" | "ramune"; label: string }[] {
  const out: { art: "star" | "ramune"; label: string }[] = [];
  if (s.best >= 5) out.push({ art: "star", label: "Gold star — 5 lectures in a row" });
  if (s.best >= 10) out.push({ art: "ramune", label: "Ramune break — 10 lectures in a row" });
  return out;
}
