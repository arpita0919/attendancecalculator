import { describe, expect, it } from "vitest";
import { guardWorker, OcrCancelled, OcrClosed } from "./ocrWorker";

/**
 * Behaves like a tesseract.js worker where it matters: terminate() nulls the
 * inner Web Worker, a job posted afterwards throws the same TypeError, and jobs
 * in flight at terminate never settle.
 */
function fakeWorker(delayMs = 5) {
  let inner: { postMessage: (id: number) => void } | null = { postMessage: () => undefined };
  let active = 0;
  const stats = { maxConcurrent: 0, posted: 0, terminated: 0 };
  return {
    stats,
    get alive() {
      return inner !== null;
    },
    recognize(id: number): Promise<{ data: { text: string } }> {
      inner!.postMessage(id); // throws "Cannot read properties of null (reading 'postMessage')" once terminated
      stats.posted++;
      active++;
      stats.maxConcurrent = Math.max(stats.maxConcurrent, active);
      return new Promise((resolve) =>
        setTimeout(() => {
          active--;
          if (inner) resolve({ data: { text: `cell ${id}` } }); // a terminated worker never answers
        }, delayMs),
      );
    },
    async terminate() {
      stats.terminated++;
      inner = null;
    },
  };
}

describe("guardWorker", () => {
  it("runs concurrent reads one at a time and finishes them all before a normal close", async () => {
    const fake = fakeWorker();
    const w = guardWorker(fake);
    const texts = await Promise.all(Array.from({ length: 6 }, (_, i) => w.run((x) => x.recognize(i))));
    expect(texts.map((t) => t.data.text)).toEqual(["cell 0", "cell 1", "cell 2", "cell 3", "cell 4", "cell 5"]);
    expect(fake.stats.maxConcurrent).toBe(1);
    await w.close();
    expect(fake.stats.terminated).toBe(1);
    expect(fake.alive).toBe(false);
  });

  it("rejects a read after close with a clear error instead of a null crash", async () => {
    const fake = fakeWorker();
    const w = guardWorker(fake);
    await w.close();
    const err = await w.run((x) => x.recognize(1)).catch((e) => e);
    expect(err).toBeInstanceOf(OcrClosed);
    expect(fake.stats.posted).toBe(0);
  });

  it("on cancel, rejects the running and queued reads at once, posts nothing more, and terminates once", async () => {
    const fake = fakeWorker(50);
    const w = guardWorker(fake);
    const reads = Array.from({ length: 4 }, (_, i) => w.run((x) => x.recognize(i)).catch((e) => e));
    await new Promise((r) => setTimeout(r, 10)); // read 0 is in flight
    const closing = w.close(new OcrCancelled());
    const results = await Promise.all(reads); // would hang forever if in-flight reads weren't rejected
    expect(results.every((r) => r instanceof OcrCancelled)).toBe(true);
    expect(fake.stats.posted).toBe(1);
    await Promise.all([closing, w.close(), w.close(new OcrCancelled())]);
    expect(fake.stats.terminated).toBe(1);
  });

  it("a read that passed the closed check in the same tick still posts before the worker is terminated", async () => {
    const fake = fakeWorker();
    const w = guardWorker(fake);
    let threw: unknown = null;
    const read = w.run((x) => {
      try {
        return x.recognize(1);
      } catch (e) {
        threw = e;
        throw e;
      }
    });
    await Promise.resolve(); // let the queued read start…
    void w.close(new OcrCancelled()); // …and close in the same macrotask
    expect(await read.catch((e) => e)).toBeInstanceOf(OcrCancelled);
    await w.close();
    expect(threw).toBeNull();
    expect(fake.stats.posted).toBe(1);
  });
});
