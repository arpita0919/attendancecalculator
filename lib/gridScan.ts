/**
 * Reads every cell of a detected timetable grid: colour, and the main text
 * line of each cell (or each half of a split cell) through an injected
 * single-line OCR function. No DOM — the browser passes Tesseract, tests and
 * scripts can pass anything.
 */
import { cellTextLines, mainLine, type LineImage } from "./cellImage";
import type { CellRead, GridScanInput, ScannedCell } from "./colourGrid";
import { sampleCellColour, type SplitKind } from "./gridColour";
import { cellBox, type CellBox, type GridGeometry } from "./gridDetect";

export type ReadLine = (line: LineImage) => Promise<CellRead>;

export interface Pixels {
  rgba: Uint8ClampedArray;
  w: number;
  h: number;
}

/** Below this confidence a 3× crop is re-read at 1× — heavy short words ("OS") sometimes fare better unscaled. */
const RETRY_BELOW = 50;

export async function readGrid(px: Pixels, g: GridGeometry, read: ReadLine, onStep?: (done: number, total: number) => void): Promise<Omit<GridScanInput, "knownSubjects">> {
  const rows = g.ys.length - 1;
  const cols = g.xs.length - 1;
  const box = (r: number, c: number): CellBox => ({ x0: g.xs[c], y0: g.ys[r], x1: g.xs[c + 1], y1: g.ys[r + 1] });

  // Plan every read up front so progress is honest.
  type Task = () => Promise<void>;
  const tasks: Task[] = [];
  const header: string[] = new Array(cols).fill("");
  const labels: string[] = new Array(rows).fill("");
  const cells: ScannedCell[] = [];

  const readMain = async (b: CellBox, part?: { split: SplitKind; index: 0 | 1 }): Promise<CellRead | null> => {
    const line = mainLine(cellTextLines(px.rgba, px.w, px.h, b, { part }));
    if (!line) return null;
    let r = await read(line);
    if (r.confidence < RETRY_BELOW) {
      const small = mainLine(cellTextLines(px.rgba, px.w, px.h, b, { part, scale: 1 }));
      if (small) {
        const r1 = await read(small);
        if (r1.confidence > r.confidence) r = r1;
      }
    }
    return r;
  };

  // Header row: every text line (period number, then its time).
  for (let c = 1; c < cols; c++)
    tasks.push(async () => {
      const lines = cellTextLines(px.rgba, px.w, px.h, box(0, c));
      const texts: string[] = [];
      for (const l of lines) texts.push((await read(l)).text);
      header[c] = texts.join(" ");
    });
  // Label column: the day (or period, if days run across the top).
  for (let r = 1; r < rows; r++)
    tasks.push(async () => {
      labels[r] = (await readMain(box(r, 0)))?.text ?? "";
    });
  // Body cells (one task per merged block).
  for (let r = 1; r < rows; r++)
    for (let c = 1; c < cols; c++) {
      const span = g.spans[r][c];
      if (!span) continue;
      tasks.push(async () => {
        const b = cellBox(g, r, c);
        const colour = sampleCellColour(px.rgba, px.w, px.h, b);
        const reads: ScannedCell["reads"] = [null, null];
        if (colour.kind === "split") {
          reads[0] = await readMain(b, { split: colour.split, index: 0 });
          reads[1] = await readMain(b, { split: colour.split, index: 1 });
        } else reads[0] = await readMain(b);
        cells.push({ row: r, col: c, span, colour, reads });
      });
    }

  for (let i = 0; i < tasks.length; i++) {
    await tasks[i]();
    onStep?.(i + 1, tasks.length);
  }
  // Labels hold only the main line; when they turn out to be periods (days across the top), add their times.
  const dayish = (t: string) => /^(mon|tue|wed|thu|fri|sat|sun|mo|tu|we|th|fr|sa|su)/i.test(t.trim());
  if (header.slice(1).filter(dayish).length > labels.slice(1).filter(dayish).length)
    for (let r = 1; r < rows; r++) {
      const texts: string[] = [];
      for (const l of cellTextLines(px.rgba, px.w, px.h, box(r, 0))) texts.push((await read(l)).text);
      labels[r] = texts.join(" ");
    }
  return { rows, cols, header, labels, cells };
}
