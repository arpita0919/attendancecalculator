/**
 * Cell colours for colour-coded timetables: the fill colour of a cell
 * (ignoring its text), two-colour split cells (diagonal, horizontal or
 * vertical divider), and grouping cells that share a colour. Pure.
 */
import type { CellBox } from "./gridDetect";

export type RGB = [number, number, number];

/** How a split cell is divided; part `a` is the upper/left one. */
export type SplitKind = "/" | "\\" | "-" | "|";

export type CellColour = { kind: "blank" } | { kind: "plain"; colour: RGB } | { kind: "split"; split: SplitKind; a: RGB; b: RGB };

/** "Redmean" weighted RGB distance — cheap and close enough to perceptual for pastel fills. */
export function colourDistance(a: RGB, b: RGB): number {
  const rm = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 3;
}

/** White, off-white and neutral greys: free periods and break columns, not subjects. */
export function isBlank(c: RGB): boolean {
  const spread = Math.max(...c) - Math.min(...c);
  const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  return (Math.min(...c) >= 222 && spread <= 18) || (spread <= 10 && lum >= 185);
}

const lumOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

function medianColour(px: number[][]): RGB {
  const med = (k: number) => {
    const v = px.map((p) => p[k]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  return [med(0), med(1), med(2)];
}

/** Which part of a split cell a point (u, v ∈ 0..1) is in: 0 = a, 1 = b, -1 = too close to the divider. */
export function partOf(split: SplitKind, u: number, v: number, margin = 0.08): -1 | 0 | 1 {
  const d = split === "/" ? u + v - 1 : split === "\\" ? v - u : split === "-" ? v - 0.5 : u - 0.5;
  // For "\" part a is the upper-right triangle (v < u).
  if (Math.abs(d) < margin) return -1;
  return d < 0 ? 0 : 1;
}

/**
 * Samples a cell's fill: the median colour of its non-text pixels, or two
 * colours when a divider splits it into two evenly coloured parts.
 */
export function sampleCellColour(rgba: Uint8ClampedArray, w: number, h: number, box: CellBox): CellColour {
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  const ix = Math.max(3, bw * 0.06);
  const iy = Math.max(3, bh * 0.06);
  const pts: { u: number; v: number; p: number[]; lum: number }[] = [];
  const step = Math.max(1, Math.round(Math.min(bw, bh) / 60));
  for (let y = Math.round(box.y0 + iy); y < box.y1 - iy; y += step)
    for (let x = Math.round(box.x0 + ix); x < box.x1 - ix; x += step) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = (y * w + x) * 4;
      const p = [rgba[i], rgba[i + 1], rgba[i + 2]];
      pts.push({ u: (x - box.x0) / bw, v: (y - box.y0) / bh, p, lum: lumOf(p[0], p[1], p[2]) });
    }
  if (pts.length < 20) return { kind: "blank" };
  // Drop text, rules and the divider: anything well darker than the typical fill.
  const lums = pts.map((q) => q.lum).sort((a, b) => a - b);
  const typical = lums[Math.floor(lums.length * 0.6)];
  const fill = pts.filter((q) => q.lum >= typical - 45);

  let best: { split: SplitKind; a: RGB; b: RGB; score: number } | null = null;
  for (const split of ["/", "\\", "-", "|"] as SplitKind[]) {
    const A = fill.filter((q) => partOf(split, q.u, q.v) === 0).map((q) => q.p);
    const B = fill.filter((q) => partOf(split, q.u, q.v) === 1).map((q) => q.p);
    if (A.length < 15 || B.length < 15) continue;
    const a = medianColour(A);
    const b = medianColour(B);
    const even = (part: number[][], m: RGB) => part.filter((p) => colourDistance(p as RGB, m) < 14).length / part.length;
    const ea = even(A, a);
    const eb = even(B, b);
    // The true divider leaves both parts evenly coloured; a wrong one mixes some of each in.
    const score = colourDistance(a, b) * ea * eb;
    if (ea > 0.7 && eb > 0.7 && (!best || score > best.score)) best = { split, a, b, score };
  }
  if (best && colourDistance(best.a, best.b) > 18) return { kind: "split", split: best.split, a: best.a, b: best.b };
  const colour = medianColour(fill.map((q) => q.p));
  return isBlank(colour) ? { kind: "blank" } : { kind: "plain", colour };
}

/**
 * Groups colours that are the same fill (JPEG noise, anti-aliasing): greedy,
 * most common first, each joining the nearest group within `threshold`.
 */
export function clusterColours(colours: RGB[], threshold = 9): { centres: RGB[]; labels: number[] } {
  const centres: { c: RGB; n: number; sum: [number, number, number] }[] = [];
  const labels = new Array<number>(colours.length).fill(-1);
  // Seed with colours that recur, so a stray tint doesn't become a group centre first.
  const order = colours
    .map((c, i) => ({ c, i, support: colours.filter((d) => colourDistance(c, d) < threshold).length }))
    .sort((a, b) => b.support - a.support);
  for (const { c, i } of order) {
    let bestK = -1;
    let bestD = Infinity;
    centres.forEach((ctr, k) => {
      const d = colourDistance(c, ctr.c);
      if (d < bestD) {
        bestD = d;
        bestK = k;
      }
    });
    if (bestK >= 0 && bestD <= threshold) {
      const ctr = centres[bestK];
      ctr.n++;
      ctr.sum = [ctr.sum[0] + c[0], ctr.sum[1] + c[1], ctr.sum[2] + c[2]];
      ctr.c = [Math.round(ctr.sum[0] / ctr.n), Math.round(ctr.sum[1] / ctr.n), Math.round(ctr.sum[2] / ctr.n)];
      labels[i] = bestK;
    } else {
      centres.push({ c, n: 1, sum: [...c] });
      labels[i] = centres.length - 1;
    }
  }
  return { centres: centres.map((c) => c.c), labels };
}

export const toHex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
