"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { SimChoice } from "./types";

export const MAX_WEEKS = 8;

interface SimState {
  /** How many weeks ahead the what-if simulator covers (1–8). */
  weeks: number;
  playing: boolean;
  choices: Record<string, SimChoice>;
  setChoices: (fn: (c: Record<string, SimChoice>) => Record<string, SimChoice>) => void;
  /** Make sure the simulator covers at least `n` weeks. */
  ensureWeeks: (n: number) => void;
  prev: () => void;
  next: () => void;
  rewind: () => void;
  play: () => void;
  stop: () => void;
}

const Ctx = createContext<SimState | null>(null);

/** Shared by the Skip Advisor simulator and the WMP transport buttons in the taskbar. */
export function SimProvider({ children }: { children: ReactNode }) {
  const [weeks, setWeeks] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [choices, setChoicesState] = useState<Record<string, SimChoice>>({});

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setWeeks((w) => {
        if (w >= MAX_WEEKS) {
          setPlaying(false);
          return w;
        }
        return w + 1;
      });
    }, 1400);
    return () => clearInterval(t);
  }, [playing]);

  const setChoices = useCallback((fn: (c: Record<string, SimChoice>) => Record<string, SimChoice>) => setChoicesState(fn), []);

  const value = useMemo<SimState>(
    () => ({
      weeks,
      playing,
      choices,
      setChoices,
      ensureWeeks: (n: number) => setWeeks((w) => Math.min(MAX_WEEKS, Math.max(w, n))),
      prev: () => setWeeks((w) => Math.max(1, w - 1)),
      next: () => setWeeks((w) => Math.min(MAX_WEEKS, w + 1)),
      rewind: () => setWeeks(1),
      play: () => {
        setWeeks((w) => (w >= MAX_WEEKS ? 1 : w));
        setPlaying((p) => !p);
      },
      stop: () => {
        setPlaying(false);
        setWeeks(1);
      },
    }),
    [weeks, playing, choices, setChoices],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSim(): SimState {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSim must be used inside <SimProvider>");
  return s;
}
