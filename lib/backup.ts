import { hasRealData } from "./dataMerge";
import { parseState } from "./store";
import { parseStreak, type Streak } from "./streak";
import type { AppState } from "./types";

/**
 * A backup file is the saved AppState with the streak alongside. The state keeps its usual
 * top-level shape, so any version of the app can import it (unknown keys are ignored), and a
 * backup made before the streak was included still imports, just without one.
 */
export interface Backup {
  state: AppState;
  /** Null for backups made before the streak was included. */
  streak: Streak | null;
}

export function backupJSON(state: AppState, streak: Streak): string {
  return JSON.stringify({ ...state, streak }, null, 2);
}

export function backupFileName(now: Date = new Date()): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `attendance-backup-${d}.json`;
}

/** Validates a backup's text. Throws when it isn't JSON or isn't an attendance backup. */
export function parseBackup(text: string): Backup {
  const raw: unknown = JSON.parse(text);
  const state = parseState(raw);
  const streak = raw && typeof raw === "object" && "streak" in raw ? parseStreak((raw as { streak: unknown }).streak) : null;
  return { state, streak };
}

/** Importing over this would lose something: ask first. Sample data or an empty app is fine to replace. */
export function importNeedsConfirm(current: AppState): boolean {
  return hasRealData(current);
}
