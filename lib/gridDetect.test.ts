import { describe, expect, it } from "vitest";
import { loadColourGrid } from "./__fixtures__/colourGrid";
import { cellBox, detectGrid, lineCentres, verticalCoverage } from "./gridDetect";
import { cleanForOcr } from "./ocrImage";

/** Rule maps for a synthetic table: lines at the given positions, with gaps where cells are merged. */
function synthRules(w: number, h: number, xs: number[], ys: number[], gaps: { x: number; y0: number; y1: number }[] = []) {
  const H = new Uint8Array(w * h);
  const V = new Uint8Array(w * h);
  for (const y of ys) for (let x = xs[0]; x <= xs[xs.length - 1]; x++) for (let t = 0; t < 2; t++) H[(y + t) * w + x] = 1;
  for (const x of xs)
    for (let y = ys[0]; y <= ys[ys.length - 1]; y++) {
      if (gaps.some((g) => g.x === x && y > g.y0 && y < g.y1)) continue;
      for (let t = 0; t < 2; t++) V[y * w + x + t] = 1;
    }
  return { h: H, v: V };
}

describe("lineCentres", () => {
  it("merges a thick line into one centre and ignores short runs", () => {
    const counts = [0, 0, 50, 60, 50, 0, 0, 5, 0, 0, 0, 80, 0];
    expect(lineCentres(counts, 20)).toEqual([3, 11]);
  });
});

describe("detectGrid on synthetic rules", () => {
  const w = 400;
  const h = 300;
  const xs = [20, 80, 160, 240, 320, 380];
  const ys = [30, 70, 130, 190, 250];

  it("finds every line and the cells between them", () => {
    const g = detectGrid(synthRules(w, h, xs, ys), w, h)!;
    expect(g.xs.map((x) => Math.round(x))).toEqual(xs.map((x) => x + 1));
    expect(g.ys.map((y) => Math.round(y))).toEqual(ys.map((y) => y + 1));
    expect(g.spans.every((r) => r.every((s) => s === 1))).toBe(true);
  });

  it("reads a missing line inside a row as a merged cell (a lab block)", () => {
    // Row 2 (y 130–190): no line at x=240 → columns 2 and 3 are one cell.
    const g = detectGrid(synthRules(w, h, xs, ys, [{ x: 240, y0: 131, y1: 190 }]), w, h)!;
    expect(g.spans[2]).toEqual([1, 1, 2, 0, 1]);
    expect(cellBox(g, 2, 2)).toEqual({ x0: 161, y0: 131, x1: 321, y1: 191 });
    expect(g.spans[1]).toEqual([1, 1, 1, 1, 1]);
  });

  it("ignores a stray line that doesn't span the table (a title underline)", () => {
    const r = synthRules(w, h, xs, ys);
    for (let x = 20; x < 120; x++) r.h[10 * w + x] = 1;
    expect(detectGrid(r, w, h)!.ys[0]).toBe(31);
  });

  it("returns null when there's no table", () => {
    expect(detectGrid({ h: new Uint8Array(w * h), v: new Uint8Array(w * h) }, w, h)).toBeNull();
  });

  it("verticalCoverage measures how much of a span a line covers", () => {
    const r = synthRules(w, h, xs, ys, [{ x: 240, y0: 131, y1: 190 }]);
    expect(verticalCoverage(r.v, w, 241, 140, 180)).toBe(0);
    expect(verticalCoverage(r.v, w, 241, 80, 120)).toBe(1);
  });
});

describe("detectGrid on a real colour-coded timetable", () => {
  const { rgba, w, h } = loadColourGrid();
  const g = detectGrid(cleanForOcr(rgba, w, h).rules, w, h)!;

  it("finds the label column, 8 period columns plus lunch, and header + 6 day rows", () => {
    expect(g.xs).toHaveLength(11);
    expect(g.ys).toHaveLength(8);
    // The lunch column is the narrow one.
    const widths = g.xs.slice(1).map((x, i) => x - g.xs[i]);
    expect(widths.indexOf(Math.min(...widths))).toBe(5);
  });

  it("spots the merged lab blocks from the missing lines", () => {
    expect(g.spans[1].slice(6)).toEqual([3, 0, 0, 1]); // Mon P5–7
    expect(g.spans[2].slice(6)).toEqual([1, 1, 2, 0]); // Tue P7–8
    expect(g.spans[3].slice(6)).toEqual([2, 0, 1, 1]); // Wed P5–6
    expect(g.spans[4].slice(6)).toEqual([3, 0, 0, 1]); // Thu P5–7
    expect(g.spans[5].every((s) => s === 1)).toBe(true);
  });
});
