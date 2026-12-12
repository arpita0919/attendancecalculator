/**
 * Finds a ruled table's grid from the rule maps lib/ocrImage builds (long
 * horizontal/vertical ink runs): line positions, and which cells are merged
 * across columns because the line between them isn't drawn in that row.
 * Pure: typed arrays in, numbers out.
 */

export interface RuleMapsLike {
  h: Uint8Array;
  v: Uint8Array;
}

export interface GridGeometry {
  /** x of each vertical line, left border first. Columns are the gaps between them. */
  xs: number[];
  /** y of each horizontal line, top border first. Rows are the gaps between them. */
  ys: number[];
  /**
   * spans[r][c] = how many columns the cell starting at (r, c) covers,
   * or 0 when (r, c) is covered by a merged cell to its left.
   */
  spans: number[][];
}

export interface CellBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Positions where `counts` reaches `min`, with runs closer than `gap` merged into one weighted centre. */
export function lineCentres(counts: ArrayLike<number>, min: number, gap = 3): number[] {
  const out: number[] = [];
  let sum = 0;
  let weight = 0;
  let last = -Infinity;
  const flush = () => {
    if (weight) out.push(Math.round(sum / weight));
    sum = 0;
    weight = 0;
  };
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] < min) continue;
    if (i - last > gap) flush();
    sum += i * counts[i];
    weight += counts[i];
    last = i;
  }
  flush();
  return out;
}

/** Fraction of y0..y1 where a vertical rule passes within ±tol of x. */
export function verticalCoverage(v: Uint8Array, w: number, x: number, y0: number, y1: number, tol = 3): number {
  let hit = 0;
  let n = 0;
  for (let y = Math.max(0, Math.round(y0)); y <= Math.round(y1); y++, n++) {
    for (let dx = -tol; dx <= tol; dx++) {
      const xx = x + dx;
      if (xx >= 0 && xx < w && v[y * w + xx]) {
        hit++;
        break;
      }
    }
  }
  return n ? hit / n : 0;
}

/**
 * Detects the table grid. Needs at least a 3×3 grid (header row + label
 * column + one cell); returns null for photos without a usable ruled table.
 */
export function detectGrid(rules: RuleMapsLike, w: number, h: number): GridGeometry | null {
  // Horizontal lines: rows of the image with a long run of rule pixels.
  const hc = new Uint32Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w; x++) n += rules.h[y * w + x];
    hc[y] = n;
  }
  let ys = lineCentres(hc, Math.max(20, w * 0.25));
  if (ys.length < 3) return null;
  // The table's horizontal extent: where most of those lines start and end.
  const extents = ys.map((y) => {
    let a = -1;
    let b = -1;
    for (let x = 0; x < w; x++)
      if (rules.h[y * w + x] || (y + 1 < h && rules.h[(y + 1) * w + x])) {
        if (a < 0) a = x;
        b = x;
      }
    return [a, b];
  });
  const sorted = (i: number) => extents.map((e) => e[i]).sort((p, q) => p - q);
  const tx0 = sorted(0)[extents.length >> 1];
  const tx1 = sorted(1)[extents.length >> 1];
  // Drop stray lines (an underline in the title) that don't span the table.
  ys = ys.filter((_, i) => extents[i][1] - extents[i][0] >= (tx1 - tx0) * 0.7);
  if (ys.length < 3) return null;
  const top = ys[0];
  const bottom = ys[ys.length - 1];

  // Vertical lines: columns with rule pixels over much of the table's height (merged cells leave gaps).
  const vc = new Uint32Array(w);
  for (let x = Math.max(0, tx0 - 6); x <= Math.min(w - 1, tx1 + 6); x++) {
    let n = 0;
    for (let y = top; y <= bottom; y++) n += rules.v[y * w + x];
    vc[x] = n;
  }
  const xs = lineCentres(vc, Math.max(10, (bottom - top) * 0.35));
  if (xs.length < 3) return null;

  // Merged cells: in each row, is the line between two columns actually drawn?
  const spans = ys.slice(0, -1).map((y0, r) => {
    const y1 = ys[r + 1];
    const inner0 = y0 + (y1 - y0) * 0.2;
    const inner1 = y1 - (y1 - y0) * 0.2;
    const present = xs.map((x, k) => k === 0 || k === xs.length - 1 || verticalCoverage(rules.v, w, x, inner0, inner1) >= 0.5);
    const row = new Array(xs.length - 1).fill(0);
    let c = 0;
    while (c < xs.length - 1) {
      let span = 1;
      while (c + span < xs.length - 1 && !present[c + span]) span++;
      row[c] = span;
      c += span;
    }
    return row;
  });
  return { xs, ys, spans };
}

/** Pixel box of the cell starting at (r, c), including any columns it spans. */
export function cellBox(g: GridGeometry, r: number, c: number): CellBox {
  const span = Math.max(1, g.spans[r]?.[c] ?? 1);
  return { x0: g.xs[c], y0: g.ys[r], x1: g.xs[c + span], y1: g.ys[r + 1] };
}
