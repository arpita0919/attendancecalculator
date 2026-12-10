export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];

export interface PreparedImage {
  /** Base64 payload without the data: prefix. */
  data: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  previewUrl: string;
  name: string;
}

const MAX_EDGE = 2000;

/**
 * Downscales large photos so uploads stay small and fast, while keeping
 * enough resolution for the model to read small table text.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new Error("Please use a PNG, JPG or WebP image.");
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not read that image.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  return {
    data: dataUrl.slice(dataUrl.indexOf(",") + 1),
    mediaType: "image/jpeg",
    previewUrl: dataUrl,
    name: file.name || "pasted-image.jpg",
  };
}
