import { describe, expect, it } from "vitest";
import { applyMark } from "./attendance";
import type { SubjectRecord } from "./types";

const list: SubjectRecord[] = [
  { id: "a", name: "Maths", attended: 10, total: 12 },
  { id: "b", name: "Physics", attended: 5, total: 8 },
];

describe("applyMark", () => {
  it("Present adds to both counts, Absent only to the total", () => {
    expect(applyMark(list, "a", true)[0]).toMatchObject({ attended: 11, total: 13 });
    expect(applyMark(list, "a", false)[0]).toMatchObject({ attended: 10, total: 13 });
  });

  it("leaves other subjects untouched", () => {
    expect(applyMark(list, "a", true)[1]).toBe(list[1]);
  });

  it("undo restores the counts from before the tap", () => {
    for (const present of [true, false]) {
      expect(applyMark(applyMark(list, "b", present), "b", present, true)).toEqual(list);
    }
  });

  it("undo never goes below zero or leaves attended above total", () => {
    const empty: SubjectRecord[] = [{ id: "z", name: "New", attended: 0, total: 0 }];
    expect(applyMark(empty, "z", true, true)[0]).toMatchObject({ attended: 0, total: 0 });
    const full: SubjectRecord[] = [{ id: "f", name: "Full", attended: 3, total: 3 }];
    expect(applyMark(full, "f", false, true)[0]).toMatchObject({ attended: 2, total: 2 });
  });

  it("does nothing for a subject that has since been deleted", () => {
    expect(applyMark(list, "gone", true, true)).toEqual(list);
  });
});
