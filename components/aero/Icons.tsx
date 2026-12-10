"use client";

import { useId, type ReactNode } from "react";

type Hue = "aqua" | "emerald" | "coral" | "violet" | "sky";

const HUES: Record<Hue, [string, string, string]> = {
  aqua: ["#b8f6ff", "#28c0e9", "#0670a8"],
  emerald: ["#d4ff9e", "#47cf3f", "#127a26"],
  coral: ["#ffe1b8", "#ff8d55", "#c8411f"],
  violet: ["#e9dcff", "#8f7cf5", "#4a37b8"],
  sky: ["#e6f8ff", "#5db6f5", "#1859b8"],
};

interface GlossIconProps {
  hue?: Hue;
  size?: number;
  shape?: "orb" | "tile";
  children: ReactNode; // white glyph drawn in a 24×24 box
  title?: string;
}

/** Glossy Aero icon: coloured gel orb/tile with a specular cap and a white glyph. */
export function GlossIcon({ hue = "aqua", size = 32, shape = "orb", children, title }: GlossIconProps) {
  const id = useId().replace(/:/g, "");
  const [a, b, c] = HUES[hue];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" style={{ flexShrink: 0 }} aria-hidden={title ? undefined : true} role={title ? "img" : undefined}>
      {title && <title>{title}</title>}
      <defs>
        <radialGradient id={`b-${id}`} cx="0.5" cy="0.9" r="0.9">
          <stop offset="0" stopColor={a} />
          <stop offset="0.5" stopColor={b} />
          <stop offset="1" stopColor={c} />
        </radialGradient>
        <linearGradient id={`g-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.1" />
        </linearGradient>
      </defs>
      {shape === "orb" ? (
        <circle cx="16" cy="16" r="14.5" fill={`url(#b-${id})`} stroke={c} strokeOpacity="0.8" />
      ) : (
        <rect x="1.5" y="1.5" width="29" height="29" rx="7" fill={`url(#b-${id})`} stroke={c} strokeOpacity="0.8" />
      )}
      <g transform="translate(4 4)" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ filter: `drop-shadow(0 1px 0.5px ${c})` }}>
        {children}
      </g>
      {shape === "orb" ? (
        <ellipse cx="16" cy="9.5" rx="10" ry="6" fill={`url(#g-${id})`} />
      ) : (
        <rect x="4" y="3" width="24" height="12" rx="5" fill={`url(#g-${id})`} />
      )}
    </svg>
  );
}

/* glyphs (24×24, white stroke) */
export const Glyph = {
  gauge: (
    <>
      <path d="M4 16a8 8 0 1 1 16 0" />
      <path d="M12 16l4-5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V5" />
      <path d="M7.5 9.5L12 5l4.5 4.5" />
      <path d="M5 19h14" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="6" width="16" height="14" rx="2" />
      <path d="M4 10.5h16M9 4v4M15 4v4" />
    </>
  ),
  leaf: (
    <>
      <path d="M6 18C6 10 11 6 19 5c0 8-4 13-12 13" />
      <path d="M6 18l7-7" />
    </>
  ),
  star: <path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  minus: <path d="M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  download: (
    <>
      <path d="M12 4v11" />
      <path d="M7.5 10.5L12 15l4.5-4.5" />
      <path d="M5 19h14" />
    </>
  ),
  sparkle: <path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3" />,
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M5 17l5-4 3 2.5 2.5-2 3.5 3" />
    </>
  ),
  table: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M4 10h16M4 14.5h16M10 5v14" />
    </>
  ),
  edit: <path d="M5 19l1-4L16 5l3 3L9 18zM14 7l3 3" />,
  trash: <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />,
  bubble: (
    <>
      <circle cx="12" cy="12" r="7" />
      <path d="M9 9.5a3.5 3.5 0 0 1 3-2" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
    </>
  ),
  warn: (
    <>
      <path d="M12 4l9 16H3z" />
      <path d="M12 10v4M12 17v.5" />
    </>
  ),
};

/** Small inline glyph for buttons (inherits currentColor). */
export function InlineGlyph({ glyph, size = 16 }: { glyph: keyof typeof Glyph; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {Glyph[glyph]}
    </svg>
  );
}
