/** Win98-style button glyphs as inline SVG, drawn on a 16-unit pixel grid in the current text colour. */
export type W98GlyphName = "prev" | "play" | "pause" | "stop" | "next" | "eject" | "rewind" | "forward" | "record" | "close" | "minimize" | "maximize";

const SHAPES: Record<W98GlyphName, React.ReactNode> = {
  prev: (
    <>
      <rect x="2" y="3" width="2" height="10" />
      <polygon points="9,3 4,8 9,13" />
      <polygon points="14,3 9,8 14,13" />
    </>
  ),
  play: <polygon points="5,3 12,8 5,13" />,
  pause: (
    <>
      <rect x="4" y="3" width="3" height="10" />
      <rect x="9" y="3" width="3" height="10" />
    </>
  ),
  stop: <rect x="4" y="4" width="8" height="8" />,
  next: (
    <>
      <polygon points="2,3 7,8 2,13" />
      <polygon points="7,3 12,8 7,13" />
      <rect x="12" y="3" width="2" height="10" />
    </>
  ),
  eject: (
    <>
      <polygon points="3,9 8,3 13,9" />
      <rect x="3" y="11" width="10" height="2" />
    </>
  ),
  rewind: (
    <>
      <polygon points="8,4 3,8 8,12" />
      <polygon points="13,4 8,8 13,12" />
    </>
  ),
  forward: (
    <>
      <polygon points="3,4 8,8 3,12" />
      <polygon points="8,4 13,8 8,12" />
    </>
  ),
  record: <circle cx="8" cy="8" r="4" />,
  close: <path d="M4 4h2l2 2 2-2h2v2l-2 2 2 2v2h-2l-2-2-2 2H4v-2l2-2-2-2z" />,
  minimize: <rect x="4" y="11" width="7" height="2" />,
  maximize: <path d="M3 3h10v10H3zM4 6v6h8V6z" fillRule="evenodd" />,
};

export function W98Glyph({ name, off, className = "", style }: { name: W98GlyphName; off?: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 16 16" className={className} style={style} aria-hidden focusable="false" shapeRendering="crispEdges">
      {/* Greyed-out glyphs get the classic white emboss one pixel down-right. */}
      {off && (
        <g fill="#fff" transform="translate(1 1)">
          {SHAPES[name]}
        </g>
      )}
      <g fill={off ? "#808080" : "currentColor"}>{SHAPES[name]}</g>
    </svg>
  );
}
