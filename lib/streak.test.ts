import { beforeEach, describe, expect, it } from "vitest";
import { getStreak, recordMark, resetStreak, stepStreak, undoMark } from "./streak";

// No localStorage under node: the streak module keeps its state in memory, which is all these need.
beforeEach(() => resetStreak());

describe("stepStreak", () => {
  it("counts presents and resets on an absent, keeping the best", () => {
    let s = { current: 0, best: 0, history: [] as (0 | 1)[] };
    s = stepStreak(s, true);
    s = stepStreak(s, true);
    s = stepStreak(s, false);
    expect(s).toEqual({ current: 0, best: 2, history: [1, 1, 0] });
  });
});

describe("undoMark", () => {
  it("takes back the latest tap exactly", () => {
    recordMark(true);
    recordMark(true);
    const before = getStreak();
    const id = recordMark(false);
    expect(getStreak().current).toBe(0);
    expect(undoMark(id)).toBe(true);
    expect(getStreak()).toEqual(before);
  });

  it("a mis-tapped Present doesn't leave a raised best behind", () => {
    const id = recordMark(true);
    expect(getStreak().best).toBe(1);
    undoMark(id);
    expect(getStreak()).toEqual({ current: 0, best: 0, history: [] });
  });

  it("undoing an older tap replays the taps after it", () => {
    recordMark(true);
    const wrong = recordMark(false); // meant Present
    recordMark(true);
    recordMark(true);
    expect(getStreak()).toEqual({ current: 2, best: 2, history: [1, 0, 1, 1] });
    undoMark(wrong);
    expect(getStreak()).toEqual({ current: 3, best: 3, history: [1, 1, 1] });
  });

  it("each tap can only be undone once", () => {
    recordMark(true);
    const id = recordMark(true);
    expect(undoMark(id)).toBe(true);
    expect(undoMark(id)).toBe(false);
    expect(getStreak()).toEqual({ current: 1, best: 1, history: [1] });
  });

  it("forgets taps from before a reset", () => {
    const id = recordMark(true);
    resetStreak();
    expect(undoMark(id)).toBe(false);
    expect(getStreak()).toEqual({ current: 0, best: 0, history: [] });
  });
});
