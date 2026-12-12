"use client";

/**
 * Browser-only OCR for both upload cards. tesseract.js is imported dynamically the first time a scan
 * starts, so it never lands in the main bundle; its worker, WASM core and
 * English model are served from /public/tesseract (see
 * scripts/copy-tesseract-assets.mjs). Recognition runs in a Web Worker on this
 * device — the image is never uploaded anywhere.
 */
import { wordsFromTesseract, type OcrWord, type TesseractLikePage } from "./ocrLayout";
import { guardWorker, OcrCancelled, OcrClosed, type GuardedWorker } from "./ocrWorker";

export { OcrCancelled, OcrClosed };

export interface OcrProgress {
  /** 0–1 across the whole job (engine download → recognition). */
  value: number;
  label: string;
}

export interface OcrResult {
  words: OcrWord[];
  text: string;
}

export interface OcrJob {
  promise: Promise<OcrResult>;
  /** Stops the worker immediately; the promise then rejects with `OcrCancelled`. */
  cancel: () => void;
}

/** How each Tesseract status maps onto one overall progress bar. */
const STAGES: Record<string, { from: number; to: number; label: string }> = {
  "loading tesseract core": { from: 0.05, to: 0.3, label: "Loading the scanner…" },
  "initializing tesseract": { from: 0.3, to: 0.35, label: "Starting the scanner…" },
  "loading language traineddata": { from: 0.35, to: 0.55, label: "Loading English text model…" },
  "initializing api": { from: 0.55, to: 0.6, label: "Getting ready…" },
  "recognizing text": { from: 0.6, to: 1, label: "Reading the text…" },
};

export interface OcrOptions {
  /**
   * How Tesseract segments the page. "sparse" finds isolated words anywhere —
   * best for timetable grids, where automatic layout analysis skips whole
   * cells. "block" reads one uniform block — best for dense ERP tables.
   */
  mode: "sparse" | "block";
}

type TesseractModule = typeof import("tesseract.js");
type TesseractWorker = Awaited<ReturnType<TesseractModule["createWorker"]>>;

/** Loads tesseract.js (first use only) and starts a worker serving its files from this site. */
async function startWorker(report: (value: number, label: string) => void, isCancelled: () => boolean): Promise<{ T: TesseractModule; worker: TesseractWorker }> {
  report(0.01, "Downloading the scanner (first time only)…");
  const mod = await import("tesseract.js");
  const T = (mod as unknown as { default?: TesseractModule }).default ?? mod;
  if (isCancelled()) throw new OcrCancelled();
  report(0.05, "Loading the scanner…");
  const base = `${window.location.origin}/tesseract`;
  const worker = await T.createWorker("eng", T.OEM.LSTM_ONLY, {
    workerPath: `${base}/worker.min.js`,
    corePath: `${base}/core`,
    langPath: `${base}/lang`,
    workerBlobURL: false,
    logger: (m) => {
      const s = STAGES[m.status];
      if (s) report(s.from + (s.to - s.from) * (m.progress || 0), s.label);
    },
  });
  if (isCancelled()) {
    await worker.terminate();
    throw new OcrCancelled();
  }
  return { T, worker };
}

/**
 * Encodes a canvas to PNG bytes. tesseract.js would do this itself inside
 * recognize(), but across macrotasks — handing it bytes means a recognize call
 * posts to the worker straight away, which the close guard relies on.
 */
function toPng(canvas: HTMLCanvasElement): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error("Couldn’t encode the image for the scanner"));
      blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf) as unknown as Buffer), reject);
    }, "image/png");
  });
}

export function recognizeImage(image: HTMLCanvasElement, onProgress: (p: OcrProgress) => void, opts: OcrOptions): OcrJob {
  let cancelled = false;
  let guarded: GuardedWorker<TesseractWorker> | null = null;
  let best = 0;
  const report = (value: number, label: string) => {
    best = Math.max(best, Math.min(1, value));
    if (!cancelled) onProgress({ value: best, label });
  };

  const promise = (async (): Promise<OcrResult> => {
    const { T, worker } = await startWorker(report, () => cancelled);
    const w = guardWorker(worker);
    guarded = w;
    try {
      await w.run((x) => x.setParameters({ tessedit_pageseg_mode: opts.mode === "sparse" ? T.PSM.SPARSE_TEXT : T.PSM.SINGLE_BLOCK }));
      const png = await toPng(image);
      const { data } = await w.run((x) => x.recognize(png, {}, { blocks: true, text: true }));
      if (cancelled) throw new OcrCancelled();
      report(1, "Done");
      return { words: wordsFromTesseract(data as TesseractLikePage), text: data.text ?? "" };
    } finally {
      await w.close();
    }
  })();

  return {
    promise: promise.catch((e) => {
      throw cancelled ? new OcrCancelled() : e;
    }),
    cancel: () => {
      cancelled = true;
      void guarded?.close(new OcrCancelled());
    },
  };
}

/** A small black-on-white image (one text line), e.g. from lib/cellImage. */
export interface LineBitmap {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

export interface LineReader {
  /** Reads one line of text (Tesseract single-line mode). Concurrent calls queue up on the one worker. */
  read(line: LineBitmap): Promise<{ text: string; confidence: number }>;
  /**
   * Idempotent. Rejects reads still queued or running with `reason` (default
   * `OcrClosed`) and terminates the worker; reads started afterwards reject with
   * it too. Pass `new OcrCancelled()` when the user cancels.
   */
  close(reason?: Error): Promise<void>;
}

/**
 * One worker for many tiny reads (every cell of a timetable grid). Loading
 * progress is reported through `onProgress`; reads are cheap after that.
 */
export async function openLineReader(onProgress: (p: OcrProgress) => void, isCancelled: () => boolean): Promise<LineReader> {
  const { T, worker } = await startWorker((value, label) => onProgress({ value, label }), isCancelled);
  const w = guardWorker(worker);
  try {
    await w.run((x) => x.setParameters({ tessedit_pageseg_mode: T.PSM.SINGLE_LINE, user_defined_dpi: "300" }));
    if (isCancelled()) throw new OcrCancelled();
  } catch (e) {
    await w.close();
    throw e;
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    await w.close();
    throw new Error("Canvas unavailable");
  }
  return {
    async read(line) {
      if (isCancelled()) throw new OcrCancelled();
      if (w.closed) throw new OcrClosed();
      // The canvas is shared, but toBlob snapshots it synchronously, so overlapping reads can't mix up their pixels.
      canvas.width = line.w;
      canvas.height = line.h;
      ctx.putImageData(new ImageData(new Uint8ClampedArray(line.data), line.w, line.h), 0, 0);
      const png = await toPng(canvas);
      const { data } = await w.run((x) => x.recognize(png));
      return { text: (data.text ?? "").trim(), confidence: data.confidence ?? 0 };
    },
    close: (reason) => w.close(reason),
  };
}
