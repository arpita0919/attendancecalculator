import { describe, expect, it } from "vitest";
import { cellTextLines, mainLine, otsu } from "./cellImage";
import { cellBox, detectGrid } from "./gridDetect";
import { loadColourGrid } from "./__fixtures__/colourGrid";
import { clusterColours, colourDistance, isBlank, partOf, sampleCellColour, toHex, type RGB } from "./gridColour";
import { cleanForOcr } from "./ocrImage";

/** A 100×80 cell image: background, optional second colour over one part, and a dark "text" bar. */
function cell(bg: RGB, opts: { second?: { colour: RGB; split: "/" | "\\" | "-" | "|" }; text?: boolean } = {}) {
  const w = 100;
  const h = 80;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let c = bg;
      if (opts.second && partOf(opts.second.split, x / w, y / h, 0) === 1) c = opts.second.colour;
      if (opts.text && y > 34 && y < 46 && x > 30 && x < 70 && (x % 6 < 3)) c = [20, 20, 20];
      rgba.set([...c, 255], (y * w + x) * 4);
    }
  return { rgba, w, h, box: { x0: 0, y0: 0, x1: w, y1: h } };
}

describe("colours", () => {
  it("treats white, off-white and neutral greys as blank", () => {
    expect(isBlank([255, 255, 255])).toBe(true);
    expect(isBlank([228, 228, 228])).toBe(true); // lunch column
    expect(isBlank([207, 232, 255])).toBe(false); // pale blue subject
    expect(isBlank([255, 243, 176])).toBe(false);
  });

  it("measures distance so JPEG noise is small and different pastels are not", () => {
    expect(colourDistance([207, 232, 255], [210, 230, 252])).toBeLessThan(9);
    expect(colourDistance([255, 243, 176], [255, 217, 194])).toBeGreaterThan(9);
  });
});

describe("sampleCellColour", () => {
  it("reads a plain cell's fill, ignoring its text", () => {
    const c = cell([214, 245, 214], { text: true });
    expect(sampleCellColour(c.rgba, c.w, c.h, c.box)).toEqual({ kind: "plain", colour: [214, 245, 214] });
  });

  it("calls a white cell blank", () => {
    const c = cell([255, 255, 255], { text: true });
    expect(sampleCellColour(c.rgba, c.w, c.h, c.box)).toEqual({ kind: "blank" });
  });

  it.each(["/", "\\", "-", "|"] as const)("detects a two-colour split cell divided by %s", (split) => {
    const c = cell([255, 214, 231], { second: { colour: [230, 220, 255], split }, text: true });
    expect(sampleCellColour(c.rgba, c.w, c.h, c.box)).toEqual({ kind: "split", split, a: [255, 214, 231], b: [230, 220, 255] });
  });
});

describe("clusterColours", () => {
  it("groups noisy copies of the same fill and keeps different fills apart", () => {
    const blue: RGB = [207, 232, 255];
    const green: RGB = [214, 245, 214];
    const labGreen: RGB = [169, 232, 169];
    const input: RGB[] = [blue, [209, 231, 253], green, [212, 246, 216], blue, labGreen, [205, 233, 255]];
    const { centres, labels } = clusterColours(input);
    expect(centres).toHaveLength(3);
    expect(labels[0]).toBe(labels[1]);
    expect(labels[0]).toBe(labels[4]);
    expect(labels[0]).toBe(labels[6]);
    expect(labels[2]).toBe(labels[3]);
    expect(labels[5]).not.toBe(labels[2]); // a lab's darker tint is its own group
  });
});

describe("cell crops for single-line OCR", () => {
  it("otsu splits a bimodal histogram between the two peaks", () => {
    const t = otsu([...new Array(100).fill(30), ...new Array(300).fill(220)]);
    expect(t).toBeGreaterThanOrEqual(30);
    expect(t).toBeLessThan(220);
  });

  it("returns nothing for a cell with no text", () => {
    const c = cell([214, 245, 214]);
    expect(cellTextLines(c.rgba, c.w, c.h, c.box)).toEqual([]);
  });
});

describe("on the real colour-coded timetable", () => {
  const { rgba, w, h } = loadColourGrid();
  const g = detectGrid(cleanForOcr(rgba, w, h).rules, w, h)!;
  const colourAt = (r: number, c: number) => sampleCellColour(rgba, w, h, cellBox(g, r, c));

  it("samples each subject's colour", () => {
    expect(colourAt(1, 1)).toMatchObject({ kind: "plain" }); // Mon P1 SPC, pale blue
    expect(toHex((colourAt(1, 1) as { colour: RGB }).colour)).toBe("#cfe8ff");
    expect(colourAt(1, 5)).toEqual({ kind: "blank" }); // lunch column
    expect(colourAt(5, 8)).toEqual({ kind: "blank" }); // a free period
  });

  it("finds both diagonally split cells and their two colours", () => {
    const tue = colourAt(2, 3);
    expect(tue).toMatchObject({ kind: "split", split: "/" });
    expect(tue.kind === "split" && [toHex(tue.a), toHex(tue.b)]).toEqual(["#ffd6e7", "#e6dcff"]); // OS / DBMS
    expect(colourAt(4, 2)).toMatchObject({ kind: "split", split: "/" }); // SPC / DS
  });

  it("groups the week's cells into one cluster per colour", () => {
    const colours: RGB[] = [];
    for (let r = 1; r < g.ys.length - 1; r++)
      for (let c = 1; c < g.xs.length - 1; c++) {
        if (!g.spans[r][c]) continue;
        const s = colourAt(r, c);
        if (s.kind === "plain") colours.push(s.colour);
        if (s.kind === "split") colours.push(s.a, s.b);
      }
    // SPC, DS, COA, EM-III, DBMS, OS, Eng Comm + four lab tints.
    expect(clusterColours(colours).centres).toHaveLength(11);
  });

  it("cuts a cell into its text lines, the subject being the biggest", () => {
    const lines = cellTextLines(rgba, w, h, cellBox(g, 1, 1)); // "SPC" over "LT-3 · AK"
    expect(lines).toHaveLength(2);
    expect(mainLine(lines)).toBe(lines[0]);
    expect(lines[0].textHeight).toBeGreaterThan(lines[1].textHeight);
  });

  it("crops just one half of a split cell", () => {
    const box = cellBox(g, 2, 3);
    const top = cellTextLines(rgba, w, h, box, { part: { split: "/", index: 0 } });
    const bottom = cellTextLines(rgba, w, h, box, { part: { split: "/", index: 1 } });
    expect(top.length).toBeGreaterThan(0);
    expect(bottom.length).toBeGreaterThan(0);
    expect(mainLine(top)!.w).toBeLessThan(mainLine(bottom)!.w); // "OS" is narrower than "DBMS"
  });
});
