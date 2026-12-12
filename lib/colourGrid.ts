/**
 * Colour-coded grid timetables (aSc Timetables style): turns the detected
 * grid, each cell's colour and each cell's OCR read into colour groups the
 * user names once ("Which subject is this colour?"), then fills every cell
 * from that mapping. Pure.
 */
import { bestMatch } from "./attendance";
import { clusterColours, isBlank, type CellColour, type RGB } from "./gridColour";
import { cleanCellText, hasLabMarker, normCode, snapCode, subjectCodes, type SubjectCode } from "./subjectSnap";
import {
  anchorPeriods,
  findSingleTimes,
  findTimeRanges,
  parseDay,
  parsePeriodNumber,
  type Anchor,
  type CellFlag,
  type DraftCell,
  type DraftPeriod,
  type DraftRow,
} from "./timetableOcr";
import { DAYS, type DayName } from "./types";

export interface CellRead {
  text: string;
  /** 0–100 from Tesseract. */
  confidence: number;
}

/** One cell (or merged block) of the table body as scanned. */
export interface ScannedCell {
  /** Grid position: row 0 is the header row, column 0 the day/label column. */
  row: number;
  col: number;
  /** Columns covered (merged blocks have no line between their periods). */
  span: number;
  colour: CellColour;
  /** Main text line of the cell — or of each half of a split cell. */
  reads: [CellRead | null, CellRead | null];
}

export interface GridScanInput {
  rows: number;
  cols: number;
  /** Text of each header-row cell, by column. */
  header: string[];
  /** Text of each label-column cell, by row. */
  labels: string[];
  cells: ScannedCell[];
  knownSubjects: string[];
}

export interface ColourGroup {
  id: number;
  /** Fill colour; null for uncoloured cells, grouped by their text instead. */
  colour: RGB | null;
  /** How many cells (or split-cell halves) have it. */
  count: number;
  /** Pre-filled answer to "Which subject is this colour?" — "" when it looks like a non-class (library, sports). */
  guess: string;
  /** The OCR votes agree and match something known. */
  confident: boolean;
  /** Distinct readings, most common first. */
  reads: string[];
  /** A cell to show as an example. */
  example: { row: number; col: number; part: 0 | 1 };
}

export interface GridCellPart {
  group: number | null;
  read: CellRead | null;
  /** The cell's own reading, snapped to a known subject when close. */
  own: string;
  /** `own` came from a known subject (not just raw OCR). */
  known: boolean;
}

export interface GridCellRef extends GridCellPart {
  alt?: GridCellPart;
  /** Continues into the next period as one class. */
  joinNext: boolean;
}

export interface ColourGridScan {
  layout: "days-as-rows" | "days-as-columns";
  periods: DraftPeriod[];
  days: { day: DayName; guessed: boolean; reason: string | null }[];
  /** cells[day][period]. */
  cells: GridCellRef[][];
  groups: ColourGroup[];
}

const BREAK_RE = /\b(lunch|break|recess|interval|tea)\b/i;
const NON_CLASS = new Set(["LIBRARY", "LIB", "SPORTS", "GAMES", "FREE", "BREAK", "LUNCH", "RECESS"]);
const LAB_WORD = /\blab\b/i;

function periodAnchor(text: string, index: number): Anchor {
  const tokens = text.split(/\s+/).filter(Boolean);
  const number = tokens.map(parsePeriodNumber).find((n) => n !== null) ?? null;
  const range = findTimeRanges(text)[0];
  return {
    center: index,
    number,
    range: range ? { start: range.startTime, end: range.endTime } : null,
    singles: range ? [] : findSingleTimes(text).map((t, k) => ({ t, y: k })),
  };
}

export function assembleGridScan(input: GridScanInput): ColourGridScan | null {
  const { rows, cols } = input;
  // Expand merged blocks so every (row, col) points at its cell.
  const at: (ScannedCell | null)[][] = Array.from({ length: rows }, () => new Array(cols).fill(null));
  for (const c of input.cells) for (let k = 0; k < c.span && c.col + k < cols; k++) if (c.row < rows) at[c.row][c.col + k] = c;

  // Which way round? Days down the side (usual), or across the top.
  const hits = (texts: string[]) => texts.slice(1).filter((t) => parseDay(t.split(/\s+/)[0] ?? "") || parseDay(t)).length;
  const sideHits = hits(input.labels);
  const topHits = hits(input.header);
  if (!sideHits && !topHits) return null;
  const daysAsRows = sideHits >= topHits;
  const dayTexts = (daysAsRows ? input.labels : input.header).slice(1);
  const periodTexts = (daysAsRows ? input.header : input.labels).slice(1);
  const cellAt = (d: number, p: number) => (daysAsRows ? at[d + 1]?.[p + 1] : at[p + 1]?.[d + 1]) ?? null;

  // ── days ──
  const days: ColourGridScan["days"] = [];
  dayTexts.forEach((t, i) => {
    const hit = parseDay(t.split(/\s+/)[0] ?? "") ?? parseDay(t);
    if (hit) days.push({ day: hit.day, guessed: hit.fuzzy, reason: hit.fuzzy ? `Read “${t}”` : null });
    else {
      // Unreadable label: the day after the previous row's (or before the next readable one).
      const prev = days[i - 1];
      const nextHit = dayTexts.slice(i + 1).map((x, k) => ({ h: parseDay(x.split(/\s+/)[0] ?? "") ?? parseDay(x), k })).find((x) => x.h);
      const idx = prev ? DAYS.indexOf(prev.day) + 1 : nextHit ? DAYS.indexOf(nextHit.h!.day) - nextHit.k - 1 : i;
      days.push({ day: DAYS[Math.max(0, Math.min(6, idx))], guessed: true, reason: t.trim() ? `Couldn’t read the day (“${t.trim()}”)` : "Day label not readable — assumed from the row order" });
    }
  });

  // ── periods (break columns like "Lunch" are left out) ──
  const allPeriods = anchorPeriods(periodTexts.map(periodAnchor));
  const isBreak = periodTexts.map((t, p) => {
    if (BREAK_RE.test(t)) return true;
    const a = periodAnchor(t, p);
    const anyClass = dayTexts.some((_, d) => {
      const c = cellAt(d, p);
      return c && (c.colour.kind !== "blank" || c.reads.some((r) => r && letters(r.text) >= 2));
    });
    return a.number === null && !a.range && !anyClass;
  });

  // ── subject vocabulary: the user's subjects first, then what this scan read confidently and often ──
  const known = input.knownSubjects;
  const plainCodes = subjectCodes(known.filter((k) => !LAB_WORD.test(k)));
  const labCodes = subjectCodes(known.filter((k) => LAB_WORD.test(k)));
  // Words this scan read confidently, more than once: they can correct shaky reads of the same code.
  const counts = new Map<string, { n: number; text: string }>();
  for (const c of input.cells)
    for (const r of c.reads) {
      const t = r ? cleanCellText(r.text) : "";
      if (r && r.confidence >= 80 && normCode(t).length >= 3) {
        const k = normCode(t);
        counts.set(k, { n: (counts.get(k)?.n ?? 0) + 1, text: t.replace(/\s*\([^)]*\)\s*/g, " ").trim() });
      }
    }
  const scanCodes: SubjectCode[] = [...counts.entries()].filter(([, v]) => v.n >= 2).map(([code, v]) => ({ code, subject: v.text }));

  const readPart = (read: CellRead | null): Omit<GridCellPart, "group"> => {
    const text = read ? cleanCellText(read.text) : "";
    if (!read || normCode(text).replace(/\s/g, "").length < 2) return { read, own: "", known: false };
    const lab = hasLabMarker(text);
    const viaLab = lab ? snapCode(text, labCodes) : null;
    if (viaLab) return { read, own: viaLab.subject, known: true };
    const viaKnown = snapCode(text, plainCodes);
    if (viaKnown) return { read, own: lab ? `${viaKnown.subject} Lab` : viaKnown.subject, known: true };
    // Shortenings edit distance can't see: "Eng Comm" → "English Communication".
    const plainName = text.replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, " ").trim();
    const viaName = plainName.length >= 3 ? bestMatch(plainName, known.filter((k) => !LAB_WORD.test(k)), 0.85) : null;
    if (viaName) return { read, own: lab ? `${viaName.name} Lab` : viaName.name, known: true };
    const viaScan = read.confidence < 70 ? snapCode(text, scanCodes) : null;
    let base = viaScan ? viaScan.subject : text.replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, " ").replace(/\s+/g, " ").trim();
    // OCR mis-cases short codes ("Os", "os"); two letters is always a code.
    if (/^[A-Za-z]{2}$/.test(base) || /^[a-z]{2,4}$/.test(base)) base = base.toUpperCase();
    return { read, own: lab ? `${base} Lab` : base, known: false };
  };

  // ── colour groups ──
  interface Part {
    cell: ScannedCell;
    index: 0 | 1;
    colour: RGB | null;
    info: Omit<GridCellPart, "group">;
  }
  const parts: Part[] = [];
  for (const cell of input.cells) {
    if (cell.row < 1 || cell.col < 1) continue;
    if (cell.colour.kind === "split") {
      parts.push({ cell, index: 0, colour: isBlank(cell.colour.a) ? null : cell.colour.a, info: readPart(cell.reads[0]) });
      parts.push({ cell, index: 1, colour: isBlank(cell.colour.b) ? null : cell.colour.b, info: readPart(cell.reads[1]) });
    } else parts.push({ cell, index: 0, colour: cell.colour.kind === "plain" ? cell.colour.colour : null, info: readPart(cell.reads[0]) });
  }
  const coloured = parts.filter((p) => p.colour);
  const { centres, labels } = clusterColours(coloured.map((p) => p.colour!));
  const groupOf = new Map<Part, number>();
  coloured.forEach((p, i) => groupOf.set(p, labels[i]));
  // Uncoloured cells with a readable name form groups by that name.
  const textKeys = new Map<string, number>();
  for (const p of parts)
    if (!p.colour && p.info.own) {
      const k = p.info.own.toUpperCase();
      if (!textKeys.has(k)) textKeys.set(k, centres.length + textKeys.size);
      groupOf.set(p, textKeys.get(k)!);
    }

  const groups: ColourGroup[] = [];
  const total = centres.length + textKeys.size;
  for (let id = 0; id < total; id++) {
    const members = parts.filter((p) => groupOf.get(p) === id);
    if (!members.length) continue;
    const votes = new Map<string, { w: number; known: boolean }>();
    for (const m of members) {
      if (!m.info.own) continue;
      const v = votes.get(m.info.own) ?? { w: 0, known: m.info.known };
      v.w += Math.max(0.3, (m.info.read?.confidence ?? 0) / 100);
      votes.set(m.info.own, v);
    }
    // "EM-III" read as "EM-II" / "EMI" in some cells: same course, and OCR drops strokes rather than adding them.
    const numeral = (x: string) => /^(.*?[A-Za-z])-?([IVX]{1,4})(\s+Lab)?$/.exec(x);
    for (const [k, v] of [...votes.entries()]) {
      const m = numeral(k);
      if (!m) continue;
      const longer = [...votes.keys()].find((o) => o !== k && numeral(o) && numeral(o)![1] === m[1] && !!numeral(o)![3] === !!m[3] && numeral(o)![2].length > m[2].length && o.includes("-"));
      if (longer) {
        votes.get(longer)!.w += v.w;
        votes.delete(k);
      }
    }
    const ranked = [...votes.entries()].sort((a, b) => b[1].w - a[1].w);
    const totalW = ranked.reduce((n, [, v]) => n + v.w, 0);
    let guess = ranked[0]?.[0] ?? "";
    if (NON_CLASS.has(guess.toUpperCase())) guess = "";
    // Show a plain cell as the example where possible — a split cell shows two subjects.
    const plain = members.filter((m) => m.cell.colour.kind !== "split");
    const example = plain.find((m) => m.info.own === ranked[0]?.[0]) ?? plain[0] ?? members[0];
    groups.push({
      id,
      colour: id < centres.length ? centres[id] : null,
      count: members.length,
      guess,
      confident: !!ranked[0] && ranked[0][1].w / totalW >= 0.6 && (ranked[0][1].known || members.length >= 2) && guess !== "",
      reads: ranked.map(([r]) => r),
      example: { row: example.cell.row, col: example.cell.col, part: example.index },
    });
  }
  groups.sort((a, b) => b.count - a.count);

  // ── the grid itself ──
  const partFor = (cell: ScannedCell | null, index: 0 | 1): GridCellPart => {
    const p = cell ? parts.find((x) => x.cell === cell && x.index === index) : undefined;
    return p ? { group: groupOf.get(p) ?? null, ...p.info } : { group: null, read: null, own: "", known: false };
  };
  const keepP = periodTexts.map((_, p) => !isBreak[p]);
  const cells: GridCellRef[][] = days.map((_, d) =>
    periodTexts
      .map((__, p) => {
        const cell = cellAt(d, p);
        const main = partFor(cell, 0);
        const ref: GridCellRef = { ...main, joinNext: false };
        if (cell?.colour.kind === "split") ref.alt = partFor(cell, 1);
        const next = p + 1 < periodTexts.length && keepP[p + 1] ? cellAt(d, p + 1) : null;
        // One class over several periods: a merged block, or the same colour carrying on next door.
        if (cell && next && (next === cell || (main.group !== null && cell.colour.kind !== "split" && next.colour.kind !== "split" && partFor(next, 0).group === main.group))) ref.joinNext = true;
        return ref;
      })
      .filter((_, p) => keepP[p]),
  );
  return {
    layout: daysAsRows ? "days-as-rows" : "days-as-columns",
    periods: allPeriods.filter((_, p) => keepP[p]),
    days,
    cells,
    groups,
  };
}

const letters = (s: string) => s.replace(/[^A-Za-z]/g, "").length;

export interface GroupChoice {
  /** Subject for every cell of this colour ("" = not a class). */
  subject: string;
  /** Different subjects share this colour: use each cell's own reading instead. */
  perCell: boolean;
}

/** Fills the grid from the confirmed colour → subject mapping, ready for the editable review grid. */
export function applyColourMapping(scan: ColourGridScan, choices: Record<number, GroupChoice>): { periods: DraftPeriod[]; rows: DraftRow[] } {
  const subjectOf = (part: GridCellPart): string => {
    if (part.group === null) return part.own;
    const c = choices[part.group];
    if (!c) return part.own;
    return c.perCell ? part.own : c.subject.trim();
  };
  const rows: DraftRow[] = scan.days.map((d, di) => ({
    day: d.day,
    dayGuessed: d.guessed,
    dayReason: d.reason,
    cells: scan.cells[di].map((ref): DraftCell => {
      const subject = subjectOf(ref);
      const raw = [ref.read?.text, ref.alt?.read?.text].filter(Boolean).join(" / ");
      let flag: CellFlag = "ok";
      let reason: string | null = null;
      const choice = ref.group !== null ? choices[ref.group] : undefined;
      if (subject && choice && !choice.perCell && ref.known && (ref.read?.confidence ?? 0) >= 80 && ref.own.toLowerCase() !== subject.toLowerCase()) {
        flag = "low";
        reason = `The text reads “${ref.own}”, but the colour says ${subject}`;
      } else if (subject && (choice?.perCell || ref.group === null) && ref.read && ref.read.confidence < 60) {
        flag = "low";
        reason = `Hard to read (${Math.round(ref.read.confidence)}% sure)`;
      }
      const cell: DraftCell = { subject, raw, flag, reason, joinNext: ref.joinNext && !!subject };
      if (ref.alt) {
        const alt = subjectOf(ref.alt);
        if (alt && alt.toLowerCase() !== subject.toLowerCase()) {
          if (!subject) return { subject: alt, raw, flag: "low", reason: "Split cell — only one half is a class", joinNext: false };
          return { ...cell, alt, flag: "low", reason: `Split cell: “${subject}” or “${alt}” — keep the one you attend`, joinNext: false };
        }
      }
      return cell;
    }),
  }));
  // Drop periods and days with no classes at all.
  const keep = scan.periods.map((_, p) => rows.some((r) => r.cells[p]?.subject));
  return {
    periods: scan.periods.filter((_, p) => keep[p]),
    rows: rows.map((r) => ({ ...r, cells: r.cells.filter((_, p) => keep[p]) })).filter((r) => r.cells.some((c) => c.subject)),
  };
}
