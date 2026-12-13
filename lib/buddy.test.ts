import { describe, expect, it } from "vitest";
import { BUDDY_LABEL, buddyMood } from "./buddy";

describe("buddyMood", () => {
  it("says 'No classes yet' for a subject with nothing held (0/0), not Borderline", () => {
    expect(buddyMood(0, 0, 75)).toBe("none");
    expect(BUDDY_LABEL[buddyMood(0, 0, 75)]).toBe("No classes yet");
  });

  it("still judges subjects that have had classes", () => {
    expect(buddyMood(10, 10, 75)).toBe("safe");
    expect(buddyMood(3, 4, 75)).toBe("borderline");
    expect(buddyMood(1, 4, 75)).toBe("below");
  });
});
