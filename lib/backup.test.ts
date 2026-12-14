import { describe, expect, it } from "vitest";
import { backupFileName, backupJSON, importNeedsConfirm, parseBackup } from "./backup";
import { emptyState, sampleState } from "./sample";
import type { AppState } from "./types";

const state: AppState = {
  ...emptyState(),
  subjects: [{ id: "s1", name: "Compiler Design", attended: 18, total: 22, own: true, code: "26CSE0105" }],
  slots: [{ id: "t1", day: "Mon", subject: "Compiler Design", startTime: "09:00", endTime: "10:00", lectureWeight: 1 }],
  settings: { target: 80, holidays: ["2026-12-25"], saturdayIsWorking: true },
  updatedAt: "2026-12-14T10:00:00.000Z",
};
const streak = { current: 4, best: 9, history: [1, 0, 1, 1, 1, 1] as (0 | 1)[] };

describe("backup", () => {
  it("round-trips the timetable, attendance, settings and streak", () => {
    const back = parseBackup(backupJSON(state, streak));
    expect(back.state).toEqual(state);
    expect(back.streak).toEqual(streak);
  });

  it("still imports a backup from before the streak was included", () => {
    const old = JSON.stringify(state);
    const back = parseBackup(old);
    expect(back.state).toEqual(state);
    expect(back.streak).toBeNull();
  });

  it("ignores a junk streak instead of failing the whole import", () => {
    const back = parseBackup(JSON.stringify({ ...state, streak: { current: "lots" } }));
    expect(back.state).toEqual(state);
    expect(back.streak).toBeNull();
  });

  it("rejects files that aren't attendance backups", () => {
    expect(() => parseBackup("not json")).toThrow();
    expect(() => parseBackup(JSON.stringify({ hello: "world" }))).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...state, subjects: [{ name: "X", attended: -1, total: 2 }] }))).toThrow();
  });

  it("names the file after the local date", () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 30))).toBe("attendance-backup-2026-01-05.json");
  });

  it("only asks before replacing real data", () => {
    expect(importNeedsConfirm(emptyState())).toBe(false);
    expect(importNeedsConfirm(sampleState())).toBe(false);
    expect(importNeedsConfirm(state)).toBe(true);
  });
});
