/**
 * Lifecycle guard around one tesseract.js worker. No DOM and no tesseract
 * import, so it can be tested with a fake worker.
 *
 * Why it exists: tesseract.js's `terminate()` sets its internal Web Worker to
 * null but never settles jobs already in flight, and `recognize()` awaits
 * `loadImage()` before it posts. Terminating while a canvas is being encoded
 * makes the later `postMessage` throw inside tesseract's (async, unawaited)
 * `send`, which surfaces as an unhandled "Cannot read properties of null
 * (reading 'postMessage')", and leaves the read hanging forever.
 *
 * The guard:
 * - runs one job at a time (jobs queue up instead of piling onto the worker);
 * - checks for close right before each job, so nothing is posted to a dead worker;
 * - rejects every queued or in-flight job as soon as the worker closes, so nothing hangs;
 * - terminates only after the current macrotask, so a job that already passed the
 *   check has posted its message by then (jobs must reach `postMessage` without
 *   waiting on a macrotask, e.g. by passing encoded bytes rather than a canvas).
 */

export class OcrCancelled extends Error {
  constructor() {
    super("Scan cancelled");
    this.name = "OcrCancelled";
  }
}

/** A read was asked of a worker that had already been closed (a lifecycle bug, not a user cancel). */
export class OcrClosed extends Error {
  constructor() {
    super("The OCR worker is already closed: a read was started after close().");
    this.name = "OcrClosed";
  }
}

export interface Terminable {
  terminate(): Promise<unknown>;
}

export interface GuardedWorker<W> {
  /** Runs `call` once every earlier job has finished. Rejects with the close reason if the worker is or becomes closed. */
  run<T>(call: (worker: W) => Promise<T>): Promise<T>;
  readonly closed: boolean;
  /** Idempotent. Rejects pending jobs with `reason` (default `OcrClosed`), then terminates the worker. */
  close(reason?: Error): Promise<void>;
}

export function guardWorker<W extends Terminable>(worker: W): GuardedWorker<W> {
  let closedBy: Error | null = null;
  let terminating: Promise<void> | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  let abort!: (reason: Error) => void;
  const aborted = new Promise<never>((_, reject) => {
    abort = reject;
  });
  aborted.catch(() => undefined);

  return {
    get closed() {
      return closedBy !== null;
    },
    run<T>(call: (w: W) => Promise<T>): Promise<T> {
      if (closedBy) return Promise.reject(closedBy);
      const turn = tail.then(() => {
        if (closedBy) throw closedBy;
        return Promise.race([call(worker), aborted]);
      });
      tail = turn.catch(() => undefined);
      return turn;
    },
    close(reason: Error = new OcrClosed()) {
      if (!terminating) {
        closedBy = reason;
        abort(reason);
        terminating = new Promise<void>((resolve) => setTimeout(resolve, 0))
          .then(() => worker.terminate())
          .then(
            () => undefined,
            () => undefined,
          );
      }
      return terminating;
    },
  };
}
