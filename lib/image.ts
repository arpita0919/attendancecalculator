import type { RuleMaps } from "./ocrImage";
import type { GridProbe } from "./timetableOcr";

export interface OcrImage {
  /** Downscaled, greyscale, thresholded, table rules removed — what Tesseract reads. */
  canvas: HTMLCanvasElement;
  /** Colour preview of the image as the user took it. */
  previewUrl: string;
  name: string;
  /** Structural hints (rules, cell colours, diagonals) in the same coordinates as the OCR words. */
  probe: GridProbe;
  /** The downscaled image's original colours (RGBA), for per-cell colour and crops. */
  colour: Uint8ClampedArray;
  width: number;
  height: number;
  /** Table rules found while cleaning, for grid detection. */
  rules: RuleMaps;
}

const OCR_WIDTH = 2000;

/** True for anything the browser might decode as an image (camera JPEGs, PNG, WebP, HEIC on Safari…). */
export const isImageFile = (f: { type: string }) => f.type === "" || f.type.startsWith("image/");

/**
 * Prepares a photo or screenshot for on-device OCR: honours EXIF rotation,
 * downscales to ~2000px wide, then greyscales and cleans it (see lib/ocrImage).
 */
export async function prepareForOcr(file: File): Promise<OcrImage> {
  const { cleanForOcr } = await import("./ocrImage");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This browser can’t open that image. Try a JPG or PNG (on iPhone, a screenshot of the photo works).");
  }
  const scale = Math.min(1, OCR_WIDTH / bitmap.width);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not read that image.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const previewUrl = canvas.toDataURL("image/jpeg", 0.75);
  const img = ctx.getImageData(0, 0, w, h);
  const colour = new Uint8ClampedArray(img.data);
  const { pixels, probe, rules } = cleanForOcr(img.data, w, h);
  img.data.set(pixels);
  ctx.putImageData(img, 0, 0);
  return { canvas, previewUrl, name: file.name || "pasted-image", probe, colour, width: w, height: h, rules };
}
