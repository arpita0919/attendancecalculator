// Copies the Tesseract worker, WASM cores and English model from node_modules
// into public/tesseract so OCR runs entirely from this app's own origin
// (no CDN requests; the photo itself never leaves the browser either way).
// Runs automatically before `npm run dev` and `npm run build`.
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = (p) => join(root, "node_modules", p);
const out = (p) => join(root, "public", "tesseract", p);

// The app uses the default LSTM-only engine, so only the *-lstm cores are needed;
// tesseract.js picks relaxed-SIMD, SIMD or plain WASM at runtime.
const files = [
  [nm("tesseract.js/dist/worker.min.js"), out("worker.min.js")],
  ...["", "simd-", "relaxedsimd-"].map((v) => [nm(`tesseract.js-core/tesseract-core-${v}lstm.wasm.js`), out(`core/tesseract-core-${v}lstm.wasm.js`)]),
  [nm("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"), out("lang/eng.traineddata.gz")],
];

let copied = 0;
for (const [from, to] of files) {
  const src = statSync(from); // throws with a clear path if a package is missing
  try {
    const dst = statSync(to);
    if (dst.size === src.size && dst.mtimeMs >= src.mtimeMs) continue;
  } catch {
    /* not copied yet */
  }
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  copied++;
}
if (copied) console.log(`tesseract: copied ${copied} asset(s) to public/tesseract`);
