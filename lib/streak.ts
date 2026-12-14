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

/** Validates untrusted JSON (localStorage or a backup file) into a Streak, or null if it isn't one. */
export function parseStreak(raw: unknown): Streak | null {
  const v = raw && typeof raw === "object" ? (raw as Partial<Streak>) : null;
  if (!v || !Number.isFinite(v.current) || !Number.isFinite(v.best) || !Array.isArray(v.history)) return null;
  return { current: Math.max(0, v.current!), best: Math.max(0, v.best!), history: v.history.filter((x) => x === 0 || x === 1).slice(-40) as (0 | 1)[] };
}

function read(): Streak {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = (raw && parseStreak(JSON.parse(raw))) || EMPTY;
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

/** The streak after one more Present / Absent tap. */
export function stepStreak(s: Streak, present: boolean): Streak {
  const current = present ? s.current + 1 : 0;
  return { current, best: Math.max(s.best, current), history: [...s.history, present ? 1 : 0].slice(-40) as (0 | 1)[] };
}

/**
 * Recent taps, oldest first, each with the streak as it stood just before it, so any one of them
 * can be taken back even after later taps. In memory only: the Undo toasts don't outlive the page.
 */
const recent: { id: number; before: Streak; present: boolean }[] = [];
let nextMarkId = 1;

/** Records a tap and returns its id for undoMark. */
export function recordMark(present: boolean): number {
  const before = read();
  const id = nextMarkId++;
  recent.push({ id, before, present });
  if (recent.length > 20) recent.shift();
  write(stepStreak(before, present));
  return id;
}

/** Takes back one tap: rewinds to just before it and replays the taps that came after. */
export function undoMark(id: number): boolean {
  const i = recent.findIndex((m) => m.id === id);
  if (i < 0) return false;
  let s = recent[i].before;
  recent.splice(i, 1);
  for (const m of recent.slice(i)) {
    m.before = s;
    s = stepStreak(s, m.present);
  }
  write(s);
  return true;
}

export function resetStreak() {
  restoreStreak(EMPTY);
}

/** Replaces the streak wholesale (e.g. from a backup). Earlier taps can no longer be undone. */
export function restoreStreak(next: Streak) {
  recent.length = 0;
  write(next);
}

/** The streak right now, outside React. */
export function getStreak(): Streak {
  return read();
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
