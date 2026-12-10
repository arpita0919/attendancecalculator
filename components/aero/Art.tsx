import type { CSSProperties } from "react";
import { ART, type ArtName } from "@/lib/assets";

interface ArtProps {
  name: ArtName;
  /** Rendered height in px (width follows the artwork's aspect ratio). */
  h?: number;
  /** Rendered width in px (overrides h). */
  w?: number;
  alt?: string;
  className?: string;
  style?: CSSProperties;
}

/** One sliced sticker from public/reference/elements. Pixel art scales crisply, glossy art smoothly. */
export function Art({ name, h, w, alt = "", className = "", style }: ArtProps) {
  const a = ART[name];
  const width = w ?? (h ? Math.round((h * a.w) / a.h) : a.w);
  const height = w ? Math.round((w * a.h) / a.w) : (h ?? a.h);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={a.src}
      width={width}
      height={height}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      draggable={false}
      className={`${a.pixel ? "art-pixel" : "art-smooth"} shrink-0 select-none ${className}`}
      style={style}
    />
  );
}
