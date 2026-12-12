/**
 * Shared geometry for OCR'd tables: words with pixel boxes → straightened
 * coordinates → visual lines → cells. Pure; used by the timetable and the
 * ERP attendance parsers.
 */

export interface OcrBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  /** 0–100, as Tesseract reports it. */
  confidence: number;
  bbox: OcrBox;
}

/**
 * Builds words from plain text. Each character is one unit wide and each line
 * ten units tall, so column-aligned text keeps its geometry.
 */
export function wordsFromText(text: string, confidence = 92): OcrWord[] {
  const out: OcrWord[] = [];
  text.split(/\r?\n/).forEach((line, li) => {
    for (const m of line.matchAll(/\S+/g)) {
      const x0 = m.index ?? 0;
      out.push({ text: m[0], confidence, bbox: { x0, x1: x0 + m[0].length, y0: li * 10, y1: li * 10 + 8 } });
    }
  });
  return out;
}

/** Structural subset of Tesseract's `Page` so this file needn't import tesseract.js. */
export interface TesseractLikePage {
  blocks: { paragraphs: { lines: { words: { text: string; confidence: number; bbox: OcrBox }[] }[] }[] }[] | null;
}

export function wordsFromTesseract(page: TesseractLikePage): OcrWord[] {
  const out: OcrWord[] = [];
  for (const b of page.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines)
        for (const w of l.words) if (w.text.trim()) out.push({ text: w.text, confidence: w.confidence, bbox: w.bbox });
  return out;
}

/* ───────────────────────── lines & cells ───────────────────────── */

export interface Cell {
  text: string;
  x0: number;
  x1: number;
  /** Border-to-border extent when "|" borders were read on both sides; otherwise the text extent. */
  bx0: number;
  bx1: number;
  y0: number;
  y1: number;
  conf: number;
}

export const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * Estimates how much the page is tilted (dy per dx) from each word and its
 * nearest neighbour to the right — in a table those pairs sit on one row, so
 * their median slope is the photo's skew.
 */
export function estimateSkew(words: OcrWord[], hMed: number): number {
  const yc = (w: OcrWord) => (w.bbox.y0 + w.bbox.y1) / 2;
  const slopes: number[] = [];
  for (const a of words) {
    let best: OcrWord | null = null;
    for (const b of words) {
      const dx = b.bbox.x0 - a.bbox.x1;
      if (dx < -hMed * 0.2 || dx > hMed * 15 || Math.abs(yc(b) - yc(a)) > hMed * 1.2 || b === a) continue;
      if (!best || b.bbox.x0 < best.bbox.x0) best = b;
    }
    if (!best) continue;
    const run = (best.bbox.x0 + best.bbox.x1) / 2 - (a.bbox.x0 + a.bbox.x1) / 2;
    if (run > hMed) slopes.push((yc(best) - yc(a)) / run);
  }
  const m = median(slopes.filter((x) => Math.abs(x) < 0.15));
  return slopes.length >= 3 ? m : 0;
}

/**
 * Straightens word coordinates by the estimated skew, so a hand-held photo
 * tilted a couple of degrees still lines up across a wide table.
 */
export function deskew(input: OcrWord[]): { words: OcrWord[]; skew: number } {
  const hMed = median(input.map((w) => w.bbox.y1 - w.bbox.y0)) || 10;
  const skew = estimateSkew(input, hMed);
  if (!skew) return { words: input, skew };
  const words = input.map((w) => {
    const dy = skew * ((w.bbox.x0 + w.bbox.x1) / 2);
    return { ...w, bbox: { ...w.bbox, y0: w.bbox.y0 - dy, y1: w.bbox.y1 - dy } };
  });
  return { words, skew };
}

/** Groups (already straightened) words into visual lines, even across empty cells. */
export function groupRows(words: OcrWord[]): OcrWord[][] {
  const hMed = median(words.map((w) => w.bbox.y1 - w.bbox.y0)) || 10;
  const tol = hMed * 0.6;
  const yc = (w: OcrWord) => (w.bbox.y0 + w.bbox.y1) / 2;
  const rows: { words: OcrWord[]; y: number }[] = [];
  for (const w of [...words].sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
    let best: (typeof rows)[number] | null = null;
    let bestD = Infinity;
    for (const r of rows) {
      const last = r.words[r.words.length - 1];
      if (last.bbox.x1 > w.bbox.x0 + hMed) continue; // overlaps horizontally: a different row
      const d = Math.abs(r.y - yc(w));
      if (d <= tol && d < bestD) {
        best = r;
        bestD = d;
      }
    }
    if (best) {
      best.words.push(w);
      best.y += (yc(w) - best.y) / best.words.length;
    } else rows.push({ words: [w], y: yc(w) });
  }
  return rows.sort((a, b) => a.y - b.y).map((r) => r.words);
}

const SEPARATOR_RE = /^[|!¦[\]{}]+$/;

/** Splits a row into cells at table borders ("|") and at gaps wider than ~2 characters. */
export function splitCells(words: OcrWord[]): Cell[] {
  const widths = words.filter((w) => w.text.length >= 2).map((w) => (w.bbox.x1 - w.bbox.x0) / w.text.length);
  const cw = median(widths) || (words[0] ? (words[0].bbox.y1 - words[0].bbox.y0) * 0.5 : 1);
  const cells: Cell[] = [];
  let cur: { parts: OcrWord[]; leftBorder: number | null } | null = null;
  let border: number | null = null; // x of the last "|" seen, if nothing came after it yet
  const flush = (rightBorder: number | null) => {
    if (!cur || cur.parts.length === 0) return;
    const ps = cur.parts;
    const len = ps.reduce((n, p) => n + p.text.length, 0) || 1;
    const x0 = Math.min(...ps.map((p) => p.bbox.x0));
    const x1 = Math.max(...ps.map((p) => p.bbox.x1));
    const boxed = cur.leftBorder !== null && rightBorder !== null;
    cells.push({
      text: ps.map((p) => p.text).join(" "),
      x0,
      x1,
      bx0: boxed ? cur.leftBorder! : x0,
      bx1: boxed ? rightBorder! : x1,
      y0: Math.min(...ps.map((p) => p.bbox.y0)),
      y1: Math.max(...ps.map((p) => p.bbox.y1)),
      conf: ps.reduce((n, p) => n + p.confidence * p.text.length, 0) / len,
    });
    cur = null;
  };
  let lastX1 = -Infinity;
  for (const w of words) {
    if (SEPARATOR_RE.test(w.text)) {
      flush(w.bbox.x0);
      border = w.bbox.x1;
      lastX1 = w.bbox.x1;
      continue;
    }
    // "|DBMS" / "OS|" — a border glued to a word.
    const lead = /^[|¦]+/.exec(w.text)?.[0].length ?? 0;
    const trail = /[|¦]+$/.exec(w.text)?.[0].length ?? 0;
    const text = w.text.slice(lead, w.text.length - trail);
    if (lead) {
      flush(w.bbox.x0);
      border = w.bbox.x0;
    }
    if (text) {
      if (cur && w.bbox.x0 - lastX1 > cw * 1.8) {
        flush(null);
        border = null;
      }
      if (!cur) cur = { parts: [], leftBorder: border };
      cur.parts.push({ ...w, text });
      border = null;
    }
    if (trail) {
      flush(w.bbox.x1);
      border = w.bbox.x1;
    }
    lastX1 = w.bbox.x1;
  }
  flush(null);
  // A single stray mark is border noise, not content (a lone digit or roman numeral may be a period number).
  return cells.filter((c) => c.text.replace(/[^A-Za-z0-9]/g, "").length >= 2 || /^[\dIVX]$/.test(c.text));
}
