"use client";

/**
 * Scans a timetable image in the browser. Colour-coded grid timetables (a
 * ruled table, e.g. aSc Timetables exports) go cell by cell: detect the grid,
 * sample each cell's colour, OCR each cell's text line, group by colour.
 * Anything else falls back to whole-page OCR and the word-based parser.
 */
import { assembleGridScan, type ColourGridScan } from "./colourGrid";
import { cellBox, detectGrid } from "./gridDetect";
import { readGrid } from "./gridScan";
import type { OcrImage } from "./image";
import { OcrCancelled, openLineReader, recognizeImage, type OcrProgress } from "./ocr";
import { parseTimetableOcr, type TimetableDraft } from "./timetableOcr";

export type TimetableScanResult =
  | {
      kind: "grid";
      scan: ColourGridScan;
      /** A small picture of one example cell per colour group, by group id. */
      examples: Record<number, string>;
    }
  | { kind: "words"; draft: TimetableDraft; text: string };

export interface TimetableScanJob {
  promise: Promise<TimetableScanResult>;
  cancel: () => void;
}

export function scanTimetable(img: OcrImage, knownSubjects: string[], onProgress: (p: OcrProgress) => void): TimetableScanJob {
  let cancelled = false;
  let stop: (() => void) | null = null;
  const isCancelled = () => cancelled;

  const words = async (): Promise<TimetableScanResult> => {
    const job = recognizeImage(img.canvas, onProgress, { mode: "sparse" });
    stop = job.cancel;
    const { words: ws, text } = await job.promise;
    return { kind: "words", draft: parseTimetableOcr(ws, { knownSubjects, probe: img.probe }), text };
  };

  const promise = (async (): Promise<TimetableScanResult> => {
    const grid = detectGrid(img.rules, img.width, img.height);
    if (!grid || grid.xs.length < 3 || grid.ys.length < 3) return words();

    let loading = true;
    const reader = await openLineReader((p) => loading && onProgress({ value: p.value * 0.45, label: p.label }), isCancelled);
    loading = false;
    stop = () => void reader.close(new OcrCancelled());
    let input;
    try {
      input = await readGrid({ rgba: img.colour, w: img.width, h: img.height }, grid, (line) => reader.read(line), (done, total) =>
        onProgress({ value: 0.45 + 0.55 * (done / total), label: `Reading cell ${done} of ${total}…` }),
      );
    } finally {
      // The only normal close: readGrid has awaited every cell read by now.
      await reader.close();
    }
    if (cancelled) throw new OcrCancelled();
    const scan = assembleGridScan({ ...input, knownSubjects });
    // A grid with no readable days isn't a timetable grid we understand: try the word-based reader.
    if (!scan || !scan.groups.length) return words();
    const examples: Record<number, string> = {};
    for (const gr of scan.groups) examples[gr.id] = thumbnail(img, cellBox(grid, gr.example.row, gr.example.col));
    return { kind: "grid", scan, examples };
  })();

  return {
    promise: promise.catch((e) => {
      throw cancelled ? new OcrCancelled() : e;
    }),
    cancel: () => {
      cancelled = true;
      stop?.();
    },
  };
}

/** A cell cut out of the original colour image, as a small data URL. */
function thumbnail(img: OcrImage, box: { x0: number; y0: number; x1: number; y1: number }): string {
  const x0 = Math.max(0, Math.round(box.x0));
  const y0 = Math.max(0, Math.round(box.y0));
  const w = Math.max(1, Math.min(img.width, Math.round(box.x1)) - x0);
  const h = Math.max(1, Math.min(img.height, Math.round(box.y1)) - y0);
  const src = document.createElement("canvas");
  src.width = w;
  src.height = h;
  const crop = new ImageData(w, h);
  for (let y = 0; y < h; y++) crop.data.set(img.colour.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  src.getContext("2d")!.putImageData(crop, 0, 0);
  const scale = Math.min(1, 180 / w, 72 / h);
  const out = document.createElement("canvas");
  out.width = Math.round(w * scale);
  out.height = Math.round(h * scale);
  out.getContext("2d")!.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}
