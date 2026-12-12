import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

/** Real pixels for tests: the colour-coded timetable render at 1200px wide (gzipped RGBA). */
export function loadColourGrid() {
  const rgba = new Uint8ClampedArray(gunzipSync(readFileSync(new URL("./colour-grid.1200.rgba.gz", import.meta.url))));
  const w = 1200;
  return { rgba, w, h: rgba.length / 4 / w };
}
