/**
 * Pixel clean-up that makes timetable photos readable for Tesseract, plus a
 * "grid probe" the parser can ask about table structure. Pure functions over
 * typed arrays (no canvas), so they run in tests and workers.
 *
 * Pipeline: greyscale → adaptive threshold (copes with shadows, uneven light
 * and white-on-dark header bars) → find long straight runs (table rules) →
 * erase them, because ruled grids otherwise make Tesseract read whole rows as
 * noise. The rule map and the original colours are kept for the probe.
 */
import type { GridProbe, OcrBox } from "./timetableOcr";

/** RGBA bytes → one luminance byte per pixel (Rec. 601 weights). */
export function toGreyscale(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
  }
  return out;
}

/**
 * Marks regions that are light text on a dark background (a navy header bar):
 * mostly dark pixels *and* some bright ones. Dim or shadowed paper is dark too,
 * but has no bright pixels, so it keeps normal dark-text thresholding.
 * Computed on a coarse block grid; returns a per-block flag and the block size.
 */
function darkTextRegions(grey: Uint8ClampedArray, w: number, h: number): { dark: Uint8Array; B: number; bw: number } {
  const B = Math.max(4, Math.round(w / 100));
  const bw = Math.ceil(w / B);
  const bh = Math.ceil(h / B);
  const darkN = new Uint32Array(bw * bh);
  const brightN = new Uint32Array(bw * bh);
  const total = new Uint32Array(bw * bh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const b = Math.floor(y / B) * bw + Math.floor(x / B);
      const g = grey[y * w + x];
      total[b]++;
      if (g < 100) darkN[b]++;
      else if (g > 170) brightN[b]++;
    }
  const dark = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      let d = 0;
      let br = 0;
      let t = 0;
      for (let yy = Math.max(0, by - 2); yy <= Math.min(bh - 1, by + 2); yy++)
        for (let xx = Math.max(0, bx - 2); xx <= Math.min(bw - 1, bx + 2); xx++) {
          const b = yy * bw + xx;
          d += darkN[b];
          br += brightN[b];
          t += total[b];
        }
      dark[by * bw + bx] = d / t > 0.55 && br / t > 0.03 && br / t < 0.4 ? 1 : 0;
    }
  return { dark, B, bw };
}

/**
 * Bradley–Roth adaptive threshold: a pixel is ink when it is `t` darker than
 * the mean of the window around it — or, inside dark regions, `t` lighter, so
 * white text on a coloured header bar still comes out as black-on-white.
 * Returns 0 for ink, 255 for paper.
 */
export function adaptiveThreshold(grey: Uint8ClampedArray, w: number, h: number, t = 0.15): Uint8ClampedArray {
  const r = Math.max(4, Math.floor(w / 64));
  // Integral image, (w+1)×(h+1), Float64 so big photos can't overflow.
  const W = w + 1;
  const I = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += grey[y * w + x];
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row;
    }
  }
  const regions = darkTextRegions(grey, w, h);
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      const g = grey[y * w + x];
      const inverted = regions.dark[Math.floor(y / regions.B) * regions.bw + Math.floor(x / regions.B)] === 1;
      const ink = inverted ? 255 - g < (255 - mean) * (1 - t) : g < mean * (1 - t);
      out[y * w + x] = ink ? 0 : 255;
    }
  }
  return out;
}

export interface RuleMaps {
  /** 1 where a horizontal rule was found. */
  h: Uint8Array;
  /** 1 where a vertical rule was found. */
  v: Uint8Array;
}

/** Marks horizontal and vertical ink runs longer than `minRun` pixels. Letters are far shorter than a table rule. */
export function findRules(bin: Uint8ClampedArray, w: number, h: number, minRun = Math.max(40, Math.floor(w / 30))): RuleMaps {
  const hm = new Uint8Array(w * h);
  const vm = new Uint8Array(w * h);
  const mark = (target: Uint8Array, idx: (k: number) => number, len: number) => {
    let start = -1;
    for (let k = 0; k <= len; k++) {
      const ink = k < len && bin[idx(k)] === 0;
      if (ink && start < 0) start = k;
      if (!ink && start >= 0) {
        if (k - start >= minRun) for (let m = start; m < k; m++) target[idx(m)] = 1;
        start = -1;
      }
    }
  };
  for (let y = 0; y < h; y++) mark(hm, (k) => y * w + k, w);
  for (let x = 0; x < w; x++) mark(vm, (k) => k * w + x, h);
  return { h: hm, v: vm };
}

/** Whitens rule pixels plus a 1px halo (anti-aliasing). */
export function eraseRules(bin: Uint8ClampedArray, rules: RuleMaps, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(bin);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!rules.h[i] && !rules.v[i]) continue;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy >= 0 && yy < h && xx >= 0 && xx < w) out[yy * w + xx] = 255;
        }
    }
  return out;
}

/** findRules + eraseRules in one go. */
export function removeRules(bin: Uint8ClampedArray, w: number, h: number, minRun?: number): Uint8ClampedArray {
  return eraseRules(bin, findRules(bin, w, h, minRun), w, h);
}

/** Answers the parser's structural questions (rules, cell colour, diagonals) from the pixels. */
export function makeGridProbe(rgba: Uint8ClampedArray, bin: Uint8ClampedArray, rules: RuleMaps, w: number, h: number): GridProbe {
  const clampX = (x: number) => Math.max(0, Math.min(w - 1, Math.round(x)));
  const clampY = (y: number) => Math.max(0, Math.min(h - 1, Math.round(y)));
  const near = (map: Uint8Array, x: number, y: number, horizontal: boolean) => {
    for (let d = -1; d <= 1; d++) {
      const xx = horizontal ? x : x + d;
      const yy = horizontal ? y + d : y;
      if (xx >= 0 && xx < w && yy >= 0 && yy < h && map[yy * w + xx]) return true;
    }
    return false;
  };
  const strongest = (map: Uint8Array, horizontal: boolean, from: number, to: number, a0: number, a1: number) => {
    const lim = horizontal ? h : w;
    const f = Math.max(0, Math.round(Math.min(from, to)));
    const t = Math.min(lim - 1, Math.round(Math.max(from, to)));
    const s0 = horizontal ? clampX(a0) : clampY(a0);
    const s1 = horizontal ? clampX(a1) : clampY(a1);
    let best = { at: (from + to) / 2, coverage: 0 };
    for (let p = f; p <= t; p++) {
      let n = 0;
      for (let s = s0; s <= s1; s++) if (horizontal ? near(map, s, p, true) : near(map, p, s, false)) n++;
      const coverage = n / Math.max(1, s1 - s0 + 1);
      if (coverage > best.coverage) best = { at: p, coverage };
    }
    return best;
  };
  return {
    verticalRule(xFrom, xTo, y0, y1) {
      const r = strongest(rules.v, false, xFrom, xTo, y0, y1);
      return { x: r.at, coverage: r.coverage };
    },
    horizontalRule(yFrom, yTo, x0, x1) {
      const r = strongest(rules.h, true, yFrom, yTo, x0, x1);
      return { y: r.at, coverage: r.coverage };
    },
    background(box: OcrBox) {
      const mx = (box.x1 - box.x0) * 0.12;
      const my = (box.y1 - box.y0) * 0.12;
      const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
      let n = 0;
      for (let y = clampY(box.y0 + my); y <= clampY(box.y1 - my); y += 2)
        for (let x = clampX(box.x0 + mx); x <= clampX(box.x1 - mx); x += 2) {
          const i = y * w + x;
          if (bin[i] === 0 || rules.h[i] || rules.v[i]) continue;
          hist[0][rgba[i * 4]]++;
          hist[1][rgba[i * 4 + 1]]++;
          hist[2][rgba[i * 4 + 2]]++;
          n++;
        }
      if (n < 30) return null;
      const med = (hs: Uint32Array) => {
        let acc = 0;
        for (let v = 0; v < 256; v++) if ((acc += hs[v]) >= n / 2) return v;
        return 255;
      };
      return [med(hist[0]), med(hist[1]), med(hist[2])];
    },
    diagonal(box: OcrBox) {
      const bw = box.x1 - box.x0;
      const bh = box.y1 - box.y0;
      if (bw < 20 || bh < 20) return false;
      const tol = Math.max(3, Math.round(bh * 0.03));
      const ink = (x: number, y: number) => {
        for (let d = -tol; d <= tol; d++) {
          const yy = clampY(y + d);
          if (bin[yy * w + clampX(x)] === 0) return true;
        }
        return false;
      };
      // The cell box is an estimate, so try the line shifted up/down a little.
      for (const dir of [1, -1])
        for (let off = -12; off <= 12; off += 3) {
          let hit = 0;
          const N = 48;
          for (let k = 0; k < N; k++) {
            const t = 0.06 + (0.88 * k) / (N - 1);
            const x = box.x0 + bw * t;
            const y = (dir === 1 ? box.y1 - bh * t : box.y0 + bh * t) + off;
            if (ink(x, y)) hit++;
          }
          if (hit / N >= 0.6) return true;
        }
      return false;
    },
  };
}

export interface CleanedImage {
  /** RGBA ready to put back on a canvas for Tesseract. */
  pixels: Uint8ClampedArray;
  probe: GridProbe;
  /** Where the table rules are (for grid detection). */
  rules: RuleMaps;
}

/** Full pipeline on RGBA pixels. */
export function cleanForOcr(rgba: Uint8ClampedArray, w: number, h: number): CleanedImage {
  const bin = adaptiveThreshold(toGreyscale(rgba), w, h);
  const rules = findRules(bin, w, h);
  const clean = eraseRules(bin, rules, w, h);
  const pixels = new Uint8ClampedArray(rgba.length);
  for (let j = 0, i = 0; j < clean.length; j++, i += 4) {
    pixels[i] = pixels[i + 1] = pixels[i + 2] = clean[j];
    pixels[i + 3] = 255;
  }
  return { pixels, probe: makeGridProbe(rgba, bin, rules, w, h), rules };
}
