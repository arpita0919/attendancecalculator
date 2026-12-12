import { describe, expect, it } from "vitest";
import { adaptiveThreshold, cleanForOcr, findRules, removeRules, toGreyscale } from "./ocrImage";

describe("toGreyscale", () => {
  it("uses perceptual weights", () => {
    const g = toGreyscale(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255]));
    expect([...g]).toEqual([255, 0, 150]);
  });
});

describe("adaptiveThreshold", () => {
  it("keeps dark text readable under a shadow gradient", () => {
    // 200×40 image: brightness fades from 240 to 120 left→right; a 4px dark stroke every 25px is 40% darker than its surroundings.
    const w = 200;
    const h = 40;
    const grey = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const paper = 240 - (120 * x) / w;
        grey[y * w + x] = x % 25 < 4 && y > 10 && y < 30 ? paper * 0.6 : paper;
      }
    const bin = adaptiveThreshold(grey, w, h);
    expect(bin[20 * w + 2]).toBe(0); // stroke in the bright part
    expect(bin[20 * w + 177]).toBe(0); // stroke in the shadow
    expect(bin[20 * w + 190]).toBe(255); // shadowed paper stays white
  });

  it("turns white text on a dark header bar into black-on-white", () => {
    const w = 300;
    const h = 60;
    const grey = new Uint8ClampedArray(w * h).fill(70); // navy bar
    for (let y = 20; y < 40; y++) for (let x = 100; x < 104; x++) grey[y * w + x] = 245; // a white stroke
    const bin = adaptiveThreshold(grey, w, h);
    expect(bin[30 * w + 101]).toBe(0); // the white stroke is ink
    expect(bin[30 * w + 150]).toBe(255); // the bar is paper
  });

  it("still reads dark text on dim, shadowed paper (no inversion without bright text)", () => {
    const w = 300;
    const h = 60;
    const grey = new Uint8ClampedArray(w * h).fill(105); // badly lit page
    for (let y = 20; y < 40; y++) for (let x = 100; x < 104; x++) grey[y * w + x] = 40; // a dark stroke
    const bin = adaptiveThreshold(grey, w, h);
    expect(bin[30 * w + 101]).toBe(0);
    expect(bin[30 * w + 150]).toBe(255);
  });
});

describe("rules", () => {
  it("erases long table borders but keeps short text strokes", () => {
    const w = 120;
    const h = 60;
    const bin = new Uint8ClampedArray(w * h).fill(255);
    for (let x = 0; x < w; x++) bin[10 * w + x] = 0; // horizontal rule
    for (let y = 0; y < h; y++) bin[y * w + 100] = 0; // vertical rule
    for (let x = 30; x < 42; x++) bin[30 * w + x] = 0; // a letter's crossbar
    const out = removeRules(bin, w, h, 40);
    expect(out[10 * w + 60]).toBe(255);
    expect(out[45 * w + 100]).toBe(255);
    expect(out[30 * w + 35]).toBe(0);
    const maps = findRules(bin, w, h, 40);
    expect(maps.h[10 * w + 60]).toBe(1);
    expect(maps.v[45 * w + 100]).toBe(1);
    expect(maps.v[10 * w + 60]).toBe(0);
  });
});

describe("grid probe on real pixels", () => {
  // 300×200 white page, a 3×2 grid of 100×100 cells with 2px rules. Row 0: a blue cell, then
  // one green block merged across columns 1–2 (no rule between them). Row 1: a cell split by a
  // diagonal, then two white cells.
  const w = 300;
  const h = 200;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const set = (x: number, y: number, c: number[]) => rgba.set([...c, 255], (y * w + x) * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, c: number[]) => {
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) set(x, y, c);
  };
  fill(0, 0, 100, 100, [200, 225, 255]);
  fill(100, 0, 300, 100, [190, 240, 190]);
  const ink = [60, 60, 60];
  for (const y of [0, 99, 100, 199]) fill(0, y, 300, y + 1, ink);
  for (const x of [0, 1, 298, 299]) fill(x, 0, x + 1, 200, ink);
  fill(99, 0, 101, 200, ink); // between columns 0|1, full height
  fill(199, 100, 201, 200, ink); // between columns 1|2, only in row 1 (row 0 is merged)
  for (let t = 0; t < 100; t++) fill(t, 199 - t, t + 2, 201 - t, ink); // diagonal in cell (0,1)
  const { probe } = cleanForOcr(rgba, w, h);

  it("finds vertical rules, and their absence inside a merged block", () => {
    expect(probe.verticalRule(80, 120, 10, 90).coverage).toBeGreaterThan(0.9);
    expect(probe.verticalRule(80, 120, 10, 90).x).toBeGreaterThanOrEqual(98);
    expect(probe.verticalRule(185, 215, 10, 90).coverage).toBeLessThan(0.1);
    expect(probe.verticalRule(185, 215, 110, 190).coverage).toBeGreaterThan(0.9);
  });

  it("finds horizontal rules", () => {
    expect(probe.horizontalRule(85, 115, 10, 290).coverage).toBeGreaterThan(0.9);
  });

  it("reads cell fill colours, ignoring rules", () => {
    expect(probe.background({ x0: 0, y0: 0, x1: 100, y1: 100 })).toEqual([200, 225, 255]);
    expect(probe.background({ x0: 100, y0: 0, x1: 200, y1: 100 })).toEqual([190, 240, 190]);
    expect(probe.background({ x0: 200, y0: 100, x1: 300, y1: 200 })).toEqual([255, 255, 255]);
  });

  it("spots a diagonally split cell", () => {
    expect(probe.diagonal({ x0: 0, y0: 100, x1: 100, y1: 200 })).toBe(true);
    expect(probe.diagonal({ x0: 100, y0: 100, x1: 200, y1: 200 })).toBe(false);
    expect(probe.diagonal({ x0: 0, y0: 0, x1: 100, y1: 100 })).toBe(false);
  });

  it("returns opaque greyscale RGBA of the same size", () => {
    const { pixels } = cleanForOcr(new Uint8ClampedArray(16 * 16 * 4).fill(200), 16, 16);
    expect(pixels.length).toBe(16 * 16 * 4);
    expect(pixels[3]).toBe(255);
    expect(pixels[0]).toBe(pixels[1]);
  });
});
