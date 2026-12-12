import { describe, expect, it } from "vitest";
import { loadColourGrid } from "./__fixtures__/colourGrid";
import type { LineImage } from "./cellImage";
import { detectGrid } from "./gridDetect";
import { readGrid } from "./gridScan";
import { cleanForOcr } from "./ocrImage";

describe("readGrid (fake OCR on real pixels)", () => {
  const { rgba, w, h } = loadColourGrid();
  const g = detectGrid(cleanForOcr(rgba, w, h).rules, w, h)!;

  it("reads every header cell, label and body cell once — merged blocks once, split cells per half", async () => {
    const seen: LineImage[] = [];
    const steps: number[] = [];
    const input = await readGrid({ rgba, w, h }, g, async (l) => (seen.push(l), { text: "X", confidence: 90 }), (done) => steps.push(done));
    expect(input.rows).toBe(7);
    expect(input.cols).toBe(10);
    expect(input.cells).toHaveLength(48); // 6 days × 9 columns, minus the 6 periods inside merged labs
    const splits = input.cells.filter((c) => c.colour.kind === "split");
    expect(splits).toHaveLength(2);
    expect(splits.every((c) => c.reads[0] && c.reads[1])).toBe(true);
    expect(input.header.slice(1).every((t) => t.length > 0)).toBe(true);
    expect(steps[steps.length - 1]).toBe(9 + 6 + 48);
  });

  it("re-reads low-confidence cells at 1× and keeps the better reading", async () => {
    let calls = 0;
    const input = await readGrid({ rgba, w, h }, g, async (l) => {
      calls++;
      // Pretend 3× crops are unreadable and 1× ones are fine (1× crops are a third the height).
      return l.textHeight > 40 ? { text: "?", confidence: 10 } : { text: "OK", confidence: 80 };
    });
    expect(calls).toBeGreaterThan(9 + 6 + 48);
    expect(input.cells.find((c) => c.row === 1 && c.col === 1)!.reads[0]).toEqual({ text: "OK", confidence: 80 });
  });
});
