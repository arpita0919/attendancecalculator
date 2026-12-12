/**
 * Prepares one timetable cell for single-line OCR: crop (optionally one half
 * of a split cell), upscale 3×, greyscale, Otsu threshold with dark text on
 * white, then cut into text lines ("SPC" / "LT-3 · AK"). Pure.
 */
import type { CellBox } from "./gridDetect";
import { partOf, type SplitKind } from "./gridColour";

export interface LineImage {
  /** RGBA, black text on white. */
  data: Uint8ClampedArray;
  w: number;
  h: number;
  /** Height of the text band before padding, in upscaled pixels — the biggest line is usually the subject. */
  textHeight: number;
}

export interface CellCropOptions {
  /** Keep only one part of a split cell (0 = upper/left, 1 = lower/right). */
  part?: { split: SplitKind; index: 0 | 1 };
  scale?: number;
}

/** Otsu's threshold for a greyscale histogram. */
export function otsu(grey: ArrayLike<number>): number {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < grey.length; i++) hist[grey[i]]++;
  const total = grey.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/** Text lines in a cell, top to bottom; empty when the cell has no text. */
export function cellTextLines(rgba: Uint8ClampedArray, w: number, h: number, box: CellBox, opts: CellCropOptions = {}): LineImage[] {
  const scale = opts.scale ?? 3;
  // Inset past the table rules and their anti-aliasing.
  const inset = 4;
  const x0 = Math.max(0, Math.round(box.x0 + inset));
  const y0 = Math.max(0, Math.round(box.y0 + inset));
  const x1 = Math.min(w, Math.round(box.x1 - inset));
  const y1 = Math.min(h, Math.round(box.y1 - inset));
  const cw = x1 - x0;
  const ch = y1 - y0;
  if (cw < 6 || ch < 6) return [];

  // Greyscale crop; the other half of a split cell (and the divider) becomes background.
  const grey = new Float32Array(cw * ch);
  const keep = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const i = ((y0 + y) * w + (x0 + x)) * 4;
      grey[y * cw + x] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      keep[y * cw + x] = opts.part ? (partOf(opts.part.split, (x0 + x - box.x0) / (box.x1 - box.x0), (y0 + y - box.y0) / (box.y1 - box.y0), 0.1) === opts.part.index ? 1 : 0) : 1;
    }
  const kept = Array.from(grey).filter((_, i) => keep[i]);
  if (kept.length < 30) return [];
  const sortedKept = [...kept].sort((a, b) => a - b);
  const background = sortedKept[Math.floor(sortedKept.length * 0.6)];
  for (let i = 0; i < grey.length; i++) if (!keep[i]) grey[i] = background;
  const lo = sortedKept[Math.floor(sortedKept.length * 0.02)];
  const hi = sortedKept[Math.floor(sortedKept.length * 0.98)];
  if (hi - lo < 40) return []; // flat fill: no text

  // Upscale (bilinear) for Tesseract, which wants text ~30px tall.
  const gw = cw * scale;
  const gh = ch * scale;
  const big = new Uint8ClampedArray(gw * gh);
  for (let y = 0; y < gh; y++) {
    const sy = Math.min(ch - 1, Math.max(0, (y + 0.5) / scale - 0.5));
    const yA = Math.floor(sy);
    const yB = Math.min(ch - 1, yA + 1);
    const fy = sy - yA;
    for (let x = 0; x < gw; x++) {
      const sx = Math.min(cw - 1, Math.max(0, (x + 0.5) / scale - 0.5));
      const xA = Math.floor(sx);
      const xB = Math.min(cw - 1, xA + 1);
      const fx = sx - xA;
      const top = grey[yA * cw + xA] * (1 - fx) + grey[yA * cw + xB] * fx;
      const bot = grey[yB * cw + xA] * (1 - fx) + grey[yB * cw + xB] * fx;
      big[y * gw + x] = top * (1 - fy) + bot * fy;
    }
  }

  // Threshold; text must come out dark, so flip light-on-dark cells.
  const t = otsu(big);
  const ink = new Uint8Array(gw * gh);
  let dark = 0;
  for (let i = 0; i < big.length; i++) if (big[i] <= t) dark++;
  const invert = dark > big.length / 2;
  for (let i = 0; i < big.length; i++) ink[i] = (big[i] <= t) !== invert ? 1 : 0;
  // Leftover rule fragments at the edges: rows/columns that are almost all ink.
  for (let y = 0; y < gh; y++) {
    let n = 0;
    for (let x = 0; x < gw; x++) n += ink[y * gw + x];
    if (n > gw * 0.7) for (let x = 0; x < gw; x++) ink[y * gw + x] = 0;
  }
  for (let x = 0; x < gw; x++) {
    let n = 0;
    for (let y = 0; y < gh; y++) n += ink[y * gw + x];
    if (n > gh * 0.7) for (let y = 0; y < gh; y++) ink[y * gw + x] = 0;
  }

  // Text lines: runs of rows containing ink.
  const rowInk = new Array(gh).fill(0);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) rowInk[y] += ink[y * gw + x];
  const minRow = Math.max(2, gw * 0.004);
  const bands: [number, number][] = [];
  let start = -1;
  for (let y = 0; y <= gh; y++) {
    const on = y < gh && rowInk[y] >= minRow;
    if (on && start < 0) start = y;
    if (!on && start >= 0) {
      bands.push([start, y]);
      start = -1;
    }
  }
  // Join bands split by a thin gap (dots on "i", the bar of a hyphen).
  const merged: [number, number][] = [];
  for (const b of bands) {
    const prev = merged[merged.length - 1];
    if (prev && b[0] - prev[1] < Math.min(prev[1] - prev[0], b[1] - b[0]) * 0.25) prev[1] = b[1];
    else merged.push([...b]);
  }
  const minHeight = 4 * scale;
  return merged
    .filter(([a, b]) => b - a >= minHeight)
    .map(([a, b]) => {
      let xa = gw;
      let xb = 0;
      for (let y = a; y < b; y++)
        for (let x = 0; x < gw; x++)
          if (ink[y * gw + x]) {
            if (x < xa) xa = x;
            if (x > xb) xb = x;
          }
      const pad = Math.round((b - a) * 0.35);
      const lw = xb - xa + 1 + pad * 2;
      const lh = b - a + pad * 2;
      const data = new Uint8ClampedArray(lw * lh * 4).fill(255);
      for (let y = a; y < b; y++)
        for (let x = xa; x <= xb; x++)
          if (ink[y * gw + x]) {
            const o = ((y - a + pad) * lw + (x - xa + pad)) * 4;
            data[o] = data[o + 1] = data[o + 2] = 0;
          }
      return { data, w: lw, h: lh, textHeight: b - a };
    });
}

/** The line most likely to be the subject: the tallest text (ties → the upper one). */
export function mainLine(lines: LineImage[]): LineImage | null {
  return lines.reduce<LineImage | null>((best, l) => (!best || l.textHeight > best.textHeight * 1.08 ? l : best), null);
}
