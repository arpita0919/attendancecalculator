"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { z } from "zod";
import { clampTarget, uid } from "./attendance";
import { emptyState, sampleState } from "./sample";
import { DAYS, type AppSettings, type AppState, type SubjectRecord, type TimetableSlot } from "./types";

const STORAGE_KEY = "aero-attendance:v1";

const SlotSchema = z.object({
  id: z.string().optional(),
  day: z.enum(DAYS),
  subject: z.string().min(1),
  startTime: z.string(),
  endTime: z.string(),
  lectureWeight: z.number().int().min(1).max(6).catch(1),
});

const SubjectSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  attended: z.number().int().min(0),
  total: z.number().int().min(0),
});

const StateSchema = z.object({
  version: z.literal(1).catch(1),
  slots: z.array(SlotSchema),
  subjects: z.array(SubjectSchema),
  settings: z.object({
    target: z.number().catch(75),
    holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).catch([]),
    saturdayIsWorking: z.boolean().catch(false),
  }),
  updatedAt: z.string().nullable().catch(null),
});

/** Validates untrusted JSON (localStorage or an imported backup) into a clean AppState. */
export function parseState(raw: unknown): AppState {
  const s = StateSchema.parse(raw);
  return {
    version: 1,
    slots: s.slots.map((x) => ({ ...x, id: x.id ?? uid() })),
    subjects: s.subjects.map((x) => ({
      ...x,
      id: x.id ?? uid(),
      attended: Math.min(x.attended, x.total),
    })),
    settings: { ...s.settings, target: clampTarget(s.settings.target) },
    updatedAt: s.updatedAt,
  };
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return parseState(JSON.parse(raw));
  } catch {
    /* corrupted or blocked storage — fall through */
  }
  return emptyState();
}

interface Store {
  state: AppState;
  /** True when nothing has been saved yet on this device. */
  isEmpty: boolean;
  setTarget: (t: number) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  replaceData: (subjects: SubjectRecord[], slots: TimetableSlot[]) => void;
  setSubjects: (fn: (s: SubjectRecord[]) => SubjectRecord[]) => void;
  setSlots: (fn: (s: TimetableSlot[]) => TimetableSlot[]) => void;
  loadSample: () => void;
  reset: () => void;
  exportJSON: () => void;
  importJSON: (file: File) => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage full / private mode: the app keeps working in memory */
    }
  }, [state]);

  const touch = useCallback(
    (fn: (s: AppState) => AppState) => setState((s) => ({ ...fn(s), updatedAt: new Date().toISOString() })),
    [],
  );

  const store = useMemo<Store>(
    () => ({
      state,
      isEmpty: state.subjects.length === 0 && state.slots.length === 0,
      setTarget: (t) => touch((s) => ({ ...s, settings: { ...s.settings, target: clampTarget(t) } })),
      updateSettings: (patch) => touch((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
      replaceData: (subjects, slots) => touch((s) => ({ ...s, subjects, slots })),
      setSubjects: (fn) => touch((s) => ({ ...s, subjects: fn(s.subjects) })),
      setSlots: (fn) => touch((s) => ({ ...s, slots: fn(s.slots) })),
      loadSample: () =>
        touch((s) => {
          const sample = sampleState();
          return { ...sample, settings: { ...sample.settings, target: s.settings.target, holidays: s.settings.holidays } };
        }),
      reset: () => setState(emptyState()),
      exportJSON: () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `attendance-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      importJSON: async (file) => {
        const text = await file.text();
        const next = parseState(JSON.parse(text));
        setState(next);
      },
    }),
    [state, touch],
  );

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside <StoreProvider>");
  return s;
}
