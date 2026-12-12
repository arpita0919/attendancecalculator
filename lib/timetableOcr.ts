/**
 * Turns raw OCR words from a timetable photo into an editable draft grid
 * (day × period) and back into the app's existing `TimetableSlot` model.
 *
 * Pure: no DOM, no Tesseract import. The browser adapter feeds it words with
 * pixel bounding boxes; tests feed it plain text via `wordsFromText`, where a
 * character column stands in for an x coordinate.
 */
import { bestMatch, nameSimilarity, subjectKey, timeToMinutes } from "./attendance";
import { deskew, groupRows, median, splitCells, type Cell, type OcrBox, type OcrWord } from "./ocrLayout";
import { DAYS, type DayName, type TimetableSlot } from "./types";

export { wordsFromTesseract, wordsFromText, type OcrBox, type OcrWord, type TesseractLikePage } from "./ocrLayout";

/* ───────────────────────── public types ───────────────────────── */

/** "ok" = looks right; "low" = probably right but worth a glance; "unrecognised" = couldn't make sense of it. */
export type CellFlag = "ok" | "low" | "unrecognised";

export interface DraftCell {
  subject: string;
  /** What OCR actually read here, for the "you typed / we read" hint. */
  raw: string;
  flag: CellFlag;
  reason: string | null;
  /** Second subject of a diagonally (or horizontally) split cell; the user picks one. */
  alt?: string;
  /** This class continues into the next period as one multi-period class (a lab block, a double period). */
  joinNext?: boolean;
}

export interface DraftPeriod {
  /** "HH:MM" 24h, or "" when the photo didn't show a readable time. */
  startTime: string;
  endTime: string;
  /** Period number as printed in the header ("3"), when there was one. */
  label?: string;
  /** Why the times are uncertain, e.g. inferred from the neighbouring periods. */
  note?: string | null;
}

export interface DraftRow {
  day: DayName;
  /** True when the day label was unreadable and inferred from the row order. */
  dayGuessed: boolean;
  /** Why the day is uncertain, e.g. "Read “Tnrsdy”". */
  dayReason?: string | null;
  /** One per period, same order as `TimetableDraft.periods`. */
  cells: DraftCell[];
}

export type DraftLayout = "days-as-rows" | "days-as-columns" | "list" | "none";

export interface TimetableDraft {
  layout: DraftLayout;
  periods: DraftPeriod[];
  rows: DraftRow[];
  /** Cells with a subject in them. */
  filled: number;
  /** Cells flagged low / unrecognised, plus rows whose day was guessed. */
  flagged: number;
  /** OCR found (almost) nothing usable: suggest a better photo or manual entry. */
  nearlyEmpty: boolean;
}

/**
 * Optional view of the image's pixels, in the same coordinates as the OCR
 * words. Lets the parser see what text alone can't: which cells are merged
 * (no rule between them, same fill colour) and which are split diagonally.
 */
export interface GridProbe {
  /** Strongest vertical table rule with x in [xFrom, xTo], and the share of y0..y1 it covers (0–1). */
  verticalRule(xFrom: number, xTo: number, y0: number, y1: number): { x: number; coverage: number };
  /** Strongest horizontal rule with y in [yFrom, yTo], and the share of x0..x1 it covers (0–1). */
  horizontalRule(yFrom: number, yTo: number, x0: number, x1: number): { y: number; coverage: number };
  /** Typical fill colour inside a box, ignoring text and rules; null if too little is visible. */
  background(box: OcrBox): [number, number, number] | null;
  /** True when a line runs corner to corner across the box (a diagonally split cell). */
  diagonal(box: OcrBox): boolean;
}

export interface ParseOptions {
  /** Subjects the user already has; OCR'd names are snapped to these when close. */
  knownSubjects?: string[];
  /** Pixel probe from lib/ocrImage; improves merged-cell and split-cell detection. */
  probe?: GridProbe;
}

/* ───────────────────────── days ───────────────────────── */

const DAY_ALIASES: Record<DayName, string[]> = {
  Mon: ["mon", "monday"],
  Tue: ["tue", "tues", "tuesday"],
  Wed: ["wed", "weds", "wednesday"],
  Thu: ["thu", "thur", "thurs", "thursday"],
  Fri: ["fri", "friday"],
  Sat: ["sat", "saturday"],
  Sun: ["sun", "sunday"],
};
const FULL_DAY: Record<DayName, string> = {
  Mon: "monday",
  Tue: "tuesday",
  Wed: "wednesday",
  Thu: "thursday",
  Fri: "friday",
  Sat: "saturday",
  Sun: "sunday",
};

/** Undo common OCR letter confusions. No day name contains "l", "rn" or "vv", so these are safe. */
function normDayToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/vv/g, "w")
    .replace(/rn/g, "m")
    .replace(/[l1|!]/g, "i")
    .replace(/0/g, "o")
    .replace(/5/g, "s")
    .replace(/[^a-z]/g, "");
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export interface DayHit {
  day: DayName;
  /** True when it took a fuzzy match (e.g. "Thnrsday") rather than an exact alias. */
  fuzzy: boolean;
}

/** Recognises a whole token as a day name: "Mon", "MONDAY", "Tues.", "Wednesdav", "Frl", "M0N". */
export function parseDay(token: string, allowFuzzy = true): DayHit | null {
  const t = normDayToken(token);
  if (t.length === 2) {
    const two: Record<string, DayName> = { mo: "Mon", tu: "Tue", we: "Wed", th: "Thu", fr: "Fri", sa: "Sat", su: "Sun" };
    return two[t] ? { day: two[t], fuzzy: false } : null;
  }
  if (t.length < 3 || t.length > 11) return null;
  for (const d of DAYS) if (DAY_ALIASES[d].includes(t)) return { day: d, fuzzy: false };
  if (!allowFuzzy) return null;
  // Full names: up to 2 edits. Short forms: 1 edit, and only if unambiguous.
  const scored = DAYS.map((d) => {
    const full = levenshtein(t, FULL_DAY[d]);
    const short = Math.min(...DAY_ALIASES[d].filter((a) => a.length <= 5).map((a) => levenshtein(t, a)));
    const dist = t.length >= 6 ? full : short;
    const limit = t.length >= 6 ? Math.min(2, Math.floor(t.length / 3)) : 1;
    return { d, dist, ok: dist <= limit && t[0] === FULL_DAY[d][0] };
  }).filter((x) => x.ok);
  if (scored.length === 0) return null;
  scored.sort((a, b) => a.dist - b.dist);
  if (scored.length > 1 && scored[0].dist === scored[1].dist) return null;
  return { day: scored[0].d, fuzzy: true };
}

/* ───────────────────────── times ───────────────────────── */

interface Atom {
  h: number;
  m: number | null;
  mer: "a" | "p" | null;
  start: number;
  end: number;
}

export interface TimeRange {
  startTime: string;
  endTime: string;
  /** Character span of the match inside the scanned text. */
  index: number;
  length: number;
}

/** "1O:OO" → "10:00", "l1.30" → "11.30". Only touches letters touching digits or a time separator. */
function fixDigits(s: string): string {
  let prev = "";
  let cur = s;
  for (let i = 0; i < 4 && cur !== prev; i++) {
    prev = cur;
    cur = cur.replace(/([\d:.])[Oo]|[Oo](?=[\d:.]\d)/g, (m, p1) => (p1 ? `${p1}0` : "0"));
    cur = cur.replace(/(\d)[lI|]|[lI|](?=\d)/g, (m, p1) => (p1 ? `${p1}1` : "1"));
  }
  return cur;
}

const ATOM_RE = /(\d{1,2})(?:\s?[:.;]\s?(\d{2})|(\d{2}))?(?:\s?([apAP])\.?\s?[mM]\b\.?)?/g;
const RANGE_SEP_RE = /^\s*(?:-|–|—|−|‒|~|=|_|to|till|until)\s*$/i;

function scanAtoms(text: string): Atom[] {
  const atoms: Atom[] = [];
  for (const m of text.matchAll(ATOM_RE)) {
    const at = m.index ?? 0;
    const before = text[at - 1];
    const after = text[at + m[0].length];
    if ((before && /[\d:.]/.test(before)) || (after && /\d/.test(after))) continue;
    // A letter glued to the front ("B1", "LH3") is a room or batch, not a time.
    if (before && /[A-Za-z]/.test(before)) continue;
    const h = Number(m[1]);
    const mins = m[2] ?? m[3];
    atoms.push({
      h,
      m: mins !== undefined ? Number(mins) : null,
      mer: m[4] ? (m[4].toLowerCase() as "a" | "p") : null,
      start: at,
      end: at + m[0].trimEnd().length,
    });
  }
  return atoms;
}

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (mins: number) => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;

function to24(h: number, mer: "a" | "p" | null): number {
  if (mer === "a") return h % 12;
  if (mer === "p") return (h % 12) + 12;
  return h;
}

function validAtom(a: Atom): boolean {
  if (a.m !== null && a.m > 59) return false;
  if (a.mer) return a.h >= 1 && a.h <= 12;
  return a.h <= 23;
}

/**
 * Resolves a pair of clock readings into 24h minutes. Rules for the usual
 * college shorthand: an am/pm on one side applies to the other unless that
 * would put the start after the end ("11-12 PM" is 11:00–12:00); with no
 * am/pm at all, 1–6 o'clock means afternoon.
 */
function resolvePair(a: Atom, b: Atom): [number, number] | null {
  if (!validAtom(a) || !validAtom(b)) return null;
  if (a.m === null && b.m === null && !a.mer && !b.mer && (a.h < 1 || a.h > 12 || b.h < 1 || b.h > 12)) return null;
  const am = a.m ?? 0;
  const bm = b.m ?? 0;
  const flip = (x: "a" | "p") => (x === "a" ? "p" : "a");
  let s: number;
  let e: number;
  if (b.mer) {
    e = to24(b.h, b.mer) * 60 + bm;
    s = to24(a.h, a.mer ?? b.mer) * 60 + am;
    if (!a.mer && s >= e) s = to24(a.h, flip(b.mer)) * 60 + am;
  } else if (a.mer) {
    s = to24(a.h, a.mer) * 60 + am;
    e = to24(b.h, a.mer) * 60 + bm;
    if (e <= s) e = to24(b.h, flip(a.mer)) * 60 + bm;
  } else {
    const sh = a.h >= 1 && a.h <= 6 ? a.h + 12 : a.h;
    s = sh * 60 + am;
    e = b.h * 60 + bm;
    if (e <= s && b.h <= 12) e += 12 * 60;
  }
  const dur = e - s;
  if (dur < 15 || dur > 5 * 60 || e > 24 * 60) return null;
  return [s, e];
}

/** Finds every time range in a string: "9:00-10:00", "9-10 AM", "0900–1000", "1:30 to 2:30", "9.00 10.00". */
export function findTimeRanges(text: string): TimeRange[] {
  const t = fixDigits(text);
  const atoms = scanAtoms(t);
  const out: TimeRange[] = [];
  for (let i = 0; i < atoms.length - 1; i++) {
    const a = atoms[i];
    const b = atoms[i + 1];
    const between = t.slice(a.end, b.start);
    const dashed = RANGE_SEP_RE.test(between);
    // OCR often drops the dash; two full "HH:MM" readings side by side still read as a range.
    const spaced = /^\s{1,3}$/.test(between) && a.m !== null && b.m !== null;
    if (!dashed && !spaced) continue;
    const r = resolvePair(a, b);
    if (!r) continue;
    out.push({ startTime: fmt(r[0]), endTime: fmt(r[1]), index: a.start, length: b.end - a.start });
    i++;
  }
  return out;
}

/** Lone clock readings with minutes or am/pm ("9:00", "2 PM"), for headers that only list start times. */
export function findSingleTimes(text: string): number[] {
  const t = fixDigits(text);
  if (findTimeRanges(t).length) return [];
  return scanAtoms(t)
    .filter((a) => validAtom(a) && (a.m !== null || a.mer))
    .map((a) => {
      const h = a.mer ? to24(a.h, a.mer) : a.h >= 1 && a.h <= 6 ? a.h + 12 : a.h;
      return h * 60 + (a.m ?? 0);
    });
}

/* ───────────────────────── rows & cells ───────────────────────── */

interface Row {
  cells: Cell[];
  y: number;
}

/** Cuts a cell into pieces at character offsets, sharing its width out proportionally. */
function sliceCell(c: Cell, cuts: { from: number; to: number }[]): Cell[] {
  const len = c.text.length || 1;
  const w = c.x1 - c.x0;
  return cuts.map(({ from, to }) => {
    const x0 = c.x0 + (w * from) / len;
    const x1 = c.x0 + (w * to) / len;
    return { text: c.text.slice(from, to).trim(), x0, x1, bx0: x0, bx1: x1, y0: c.y0, y1: c.y1, conf: c.conf };
  });
}

/** A cell holding several time ranges or day names (OCR merged neighbouring columns) becomes several cells. */
function explodeHeaderCells(cells: Cell[]): Cell[] {
  return cells.flatMap((c) => {
    const ranges = findTimeRanges(c.text);
    if (ranges.length >= 2) return sliceCell(c, ranges.map((r) => ({ from: r.index, to: r.index + r.length })));
    const words = [...c.text.matchAll(/\S+/g)];
    if (words.length >= 2 && words.every((m) => parseDay(m[0], false)))
      return sliceCell(c, words.map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length })));
    return [c];
  });
}

/* ───────────────────────── subject cleaning ───────────────────────── */

const BREAK_WORDS = new Set(["break", "lunch", "recess", "short", "long", "tea", "interval", "free", "period", "library", "lib", "sports", "games", "nil", "off", "holiday"]);
const HEADER_WORDS = new Set(["day", "days", "time", "timing", "timings", "period", "periods", "slot", "hour", "hours", "day/time", "time/day"]);
const LAB_RE = /\b(lab|labs|laboratory|practical|practicals|prac|workshop)\b/i;

function isBreak(text: string): boolean {
  const words = text.toLowerCase().replace(/[^a-z ]+/g, " ").split(" ").filter(Boolean);
  if (words.length === 0) return /^[-–—_x.\s]+$/i.test(text.trim());
  return words.every((w) => BREAK_WORDS.has(w));
}

function isHeaderWord(text: string): boolean {
  const t = text.toLowerCase().replace(/[^a-z/ ]+/g, "").trim();
  return t.split(/[\s/]+/).filter(Boolean).every((w) => HEADER_WORDS.has(w));
}

const letters = (s: string) => s.replace(/[^A-Za-z]/g, "").length;

const ROOM_SRC = String.raw`\b(?:room|rm|lh|lt|cl|cr|tr|sr|hall|r|lab\s*no\.?)\s?[-.:#]?\s?\d{1,4}[a-z]?\b`;
const ROOM_RE_G = new RegExp(ROOM_SRC, "gi");

/** Strips room numbers, teacher names/initials, batch labels and OCR debris from a cell. */
export function cleanSubject(text: string): string {
  return text
    .replace(/[([{][^)\]}]*[)\]}]?/g, " ")
    .replace(/\b(?:dr|prof|mr|mrs|ms)\.?\s+[a-z]+(?:\s+[a-z]\.?)*/gi, " ")
    .replace(ROOM_RE_G, " ")
    .replace(/\b[a-z]{1,2}\s?-\s?\d{2,4}[a-z]?\b/gi, " ")
    .replace(/\b[a-z]{2,4}\d{3,4}[a-z]?\b/gi, " ")
    .replace(/\b\d{2,}[a-z]?\b/gi, " ")
    .replace(/\b(?:batch\s*[a-z]?\d+|[bg]\s?\d)\b/gi, " ")
    .replace(/[^A-Za-z0-9&+#.\-/' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-./'& ]+|[-./'& ]+$/g, "")
    .trim();
}

/** "(Lab)", "[P]", "(Practical)" → " Lab", so the marker survives the bracket-stripping in cleanSubject. */
function normalizeLab(s: string): string {
  return s.replace(/[([{]\s*(?:lab|labs|laboratory|practical|prac|p)\s*[)\]}]/gi, " Lab ").replace(/\s+/g, " ").trim();
}

/** A follow-up line of short upper-case codes ("LT-S · KG" with the digit misread): room/teacher, not more subject. */
function isCodeLine(s: string): boolean {
  const t = s.trim();
  return !LAB_RE.test(t) && /^[A-Z0-9\s·.\-&|:/]+$/.test(t) && t.split(/[\s·.\-&|:/]+/).filter(Boolean).every((w) => w.replace(/[^A-Z]/g, "").length <= 3);
}

/** A cell line that only carries a room or batch, maybe with a teacher ("LT-3 · AK", "Rm 204", "CL-2 Batch B1 & B2"). */
function isDetailLine(s: string): boolean {
  const t = s.trim();
  if (!t || /^(dr|prof|mr|mrs|ms|miss)\b\.?\s/i.test(t)) return true;
  if (!/\d/.test(t)) return false;
  // "Physics (R-12)" still has a subject in it; "LT-3 · AK" doesn't.
  return letters(cleanSubject(t)) < 3;
}

/** Digit zero read for the letter O inside words: "0S" → "OS", "C0mputer" → "Computer". Room numbers keep their zeros. */
function fixLetters(s: string): string {
  return s
    .replace(/(^|[-\s])([Il1|]*[Il][Il1|]*)(?=$|[\s)])/g, (m, pre, num) => (num.length <= 4 ? pre + "I".repeat(num.length) : m)) // "EM-Ill" → "EM-III"
    .replace(/\b0(?=[A-Za-z]+\b)/g, "O").replace(/([A-Za-z])0(?=[A-Za-z]|\b)/g, (m, a, at, str) => (/\d/.test(str[at + 2] ?? "") ? m : `${a}O`));
}

/** Second-line "RKS" under a subject is teacher initials; "LAB" is not. */
const isInitials = (s: string) => /^[A-Z]{2,4}\.?$/.test(s.trim()) && !LAB_RE.test(s);

interface Part {
  text: string;
  conf: number;
}

function finalizeCell(parts: Part[], known: string[], meta?: CellMeta): DraftCell {
  const cell = readCell(parts, known);
  if (!meta) return cell;
  if (meta.missing && !cell.subject && !cell.raw) return { subject: "", raw: "", flag: "unrecognised", reason: meta.reason ?? "Couldn’t read this cell" };
  const out = { ...cell };
  if (meta.altParts) {
    const alt = readCell(meta.altParts, known);
    if (alt.subject && subjectKey(alt.subject) !== subjectKey(out.subject)) {
      out.alt = alt.subject;
      out.raw = [cell.raw, alt.raw].filter(Boolean).join(" / ");
      out.flag = out.flag === "unrecognised" ? "unrecognised" : "low";
      out.reason = `Split cell: “${out.subject || "?"}” or “${alt.subject}” — keep the one you attend`;
    }
    return out;
  }
  if (meta.flag && out.subject && out.flag === "ok") {
    out.flag = meta.flag;
    out.reason = meta.reason ?? out.reason;
  }
  return out;
}

/** "EM-I" when you have "Engineering Mathematics III": same stem, numeral garbled by OCR. */
function stemHit(name: string, known: string[]): string | null {
  const stem = (t: string) => t.replace(/[\s-]+([ivxnl1|]{1,4}|\d{1,2})$/i, "");
  if (stem(name) === name) return null;
  const hit = bestMatch(stem(name), known.map(stem));
  return hit && hit.score >= 0.85 ? known.find((k) => stem(k) === hit.name) ?? null : null;
}

function readCell(parts: Part[], known: string[]): DraftCell {
  const kept = parts.map((p) => ({ ...p, text: normalizeLab(fixLetters(p.text)) })).filter((p) => p.text.trim() && !isBreak(p.text));
  const raw = kept.map((p) => p.text.trim()).join(" ");
  if (!kept.length) return { subject: "", raw: "", flag: "ok", reason: null };
  // The subject is the first line that isn't a room/teacher/batch line; later lines only add plain words (a wrapped name, "Lab").
  const firstIdx = kept.findIndex((p) => !isDetailLine(p.text));
  if (firstIdx < 0) {
    if (raw.replace(/\W/g, "").length < 2) return { subject: "", raw: "", flag: "ok", reason: null };
    return { subject: "", raw, flag: "unrecognised", reason: `Only found “${raw}” here — the subject wasn’t readable` };
  }
  // "RKS" under a subject is teacher initials, but an all-caps first line ("DBMS") is the subject itself.
  const body = [kept[firstIdx], ...kept.slice(firstIdx + 1).filter((p) => !/\d/.test(p.text) && !isInitials(p.text) && !isDetailLine(p.text) && !isCodeLine(p.text))];
  const len = body.reduce((n, p) => n + p.text.length, 0) || 1;
  const conf = body.reduce((n, p) => n + p.conf * p.text.length, 0) / len;
  const joined = cleanSubject(body.map((p) => p.text).join(" "));
  const first = cleanSubject(body[0].text);

  if (letters(joined) < 2) {
    if (letters(raw) < 2 && raw.replace(/\W/g, "").length < 2) return { subject: "", raw: "", flag: "ok", reason: null };
    const fallback = raw.replace(/[^A-Za-z0-9&+#.\-/' ]+/g, " ").replace(/\s+/g, " ").trim();
    return { subject: letters(fallback) >= 2 ? fallback : "", raw, flag: "unrecognised", reason: `Couldn’t find a subject name in “${raw}”` };
  }
  const junk = raw.replace(/[A-Za-z0-9\s()[\]&+#.\-/':,]/g, "").length;
  if (junk / raw.replace(/\s/g, "").length >= 0.25) {
    return { subject: joined, raw, flag: "unrecognised", reason: `“${raw}” looks garbled` };
  }

  // OCR often mis-cases short codes: "os"/"Ds" → "OS"/"DS". Two letters is always a code; leave "Art", "Bio" alone.
  let subject = /^[a-z]{2,4}$/.test(joined) || /^[A-Za-z]{2}$/.test(joined) ? joined.toUpperCase() : joined;
  let flag: CellFlag = "ok";
  let reason: string | null = null;
  if (known.length) {
    const tries = [joined, first].map((c) => ({ c, m: bestMatch(c, known) })).filter((t) => t.m);
    tries.sort((a, b) => b.m!.score - a.m!.score);
    const hit = tries[0]?.m;
    const base = LAB_RE.test(joined) ? joined.replace(new RegExp(LAB_RE.source, "gi"), " ").replace(/\s+/g, " ").trim() : "";
    const baseHit = !hit && base ? bestMatch(base, known.filter((k) => !LAB_RE.test(k))) : null;
    if (hit) {
      subject = hit.name;
      if (hit.score < 0.8) {
        flag = "low";
        reason = `Read “${raw}” — guessed ${hit.name}`;
      }
    } else if (stemHit(joined, known)) {
      const sh = stemHit(joined, known)!;
      subject = sh;
      flag = "low";
      reason = `Read “${raw}” — guessed ${sh}`;
    } else if (baseHit && baseHit.score >= 0.8) {
      // "DS (Lab)" when you have "Data Structures": a lab is usually its own attendance subject.
      subject = `${baseHit.name} Lab`;
      flag = "low";
      reason = `New lab subject, based on ${baseHit.name}`;
    } else {
      flag = "low";
      reason = `“${joined}” isn’t one of your subjects`;
    }
  }
  if (flag === "ok" && /[A-Za-z]\s?\/\s?[A-Za-z]/.test(subject)) {
    flag = "low";
    reason = "Two subjects in one cell? Keep the one you attend.";
  }
  if (conf < 60) {
    flag = "low";
    reason = reason ?? `Hard to read (${Math.round(conf)}% sure)`;
  }
  return { subject, raw, flag, reason };
}

/* ───────────────────────── layouts ───────────────────────── */

/** Extra per-cell findings from the grid layout that finalizeCell folds in. */
interface CellMeta {
  /** The other half of a split cell. */
  altParts?: Part[];
  /** Nothing was read, but the pixels say a class is there (a coloured cell). */
  missing?: boolean;
  flag?: CellFlag;
  reason?: string;
}

interface Builder {
  day: DayName;
  dayGuessed: boolean;
  dayReason: string | null;
  cells: Part[][];
  meta?: (CellMeta | undefined)[];
}

interface Column {
  center: number;
  x0: number;
  x1: number;
}

/**
 * Index of the column(s) a cell belongs to. A cell spans several columns
 * (a merged lab cell) when its borders enclose several column centres, when
 * its text alone is wider than a column, or when a lab's text sits centred
 * on the line between two columns.
 */
function assignColumns(c: { text: string; x0: number; x1: number; bx0: number; bx1: number }, cols: Column[], spacing: number): number[] {
  const within = (a: number, b: number) => cols.map((col, i) => ({ col, i })).filter(({ col }) => col.center >= a && col.center <= b).map((x) => x.i);
  const boxed = within(c.bx0, c.bx1);
  if (boxed.length >= 2 && (c.bx0 !== c.x0 || c.bx1 !== c.x1)) return boxed;
  const covered = within(c.x0, c.x1);
  if (covered.length >= 2 && c.x1 - c.x0 > spacing * 1.3) return covered;
  const mid = (c.x0 + c.x1) / 2;
  let best = 0;
  for (let i = 1; i < cols.length; i++) if (Math.abs(cols[i].center - mid) < Math.abs(cols[best].center - mid)) best = i;
  if (LAB_RE.test(normalizeLab(c.text))) {
    const other = mid > cols[best].center ? best + 1 : best - 1;
    if (cols[other] && Math.abs(mid - (cols[best].center + cols[other].center) / 2) < spacing * 0.15) return [Math.min(best, other), Math.max(best, other)];
  }
  return [best];
}

/** Captions under a table ("Class Teacher: Prof. X", a legend line) aren't second lines of a cell. */
const looksLikeCaption = (cells: Cell[], spacing: number) => cells.some((c) => c.x1 - c.x0 > spacing * 1.5 || /[A-Za-z]:(\s|$)/.test(c.text));

function columnsOf(cells: Cell[]): { cols: Column[]; spacing: number; labelEdge: number } {
  const cols = cells.map((c) => ({ center: (c.x0 + c.x1) / 2, x0: c.x0, x1: c.x1 })).sort((a, b) => a.center - b.center);
  const gaps = cols.slice(1).map((c, i) => c.center - cols[i].center);
  const spacing = median(gaps) || Math.max(...cols.map((c) => c.x1 - c.x0), 1);
  // Anything left of the first column's left edge belongs to the row-label column.
  const labelEdge = Math.min(cols[0].x0, cols[0].center - spacing / 2);
  return { cols, spacing, labelEdge };
}

function dayLedRow(row: Row): DayHit | null {
  const first = row.cells[0];
  if (!first) return null;
  return parseDay(first.text) ?? parseDay(first.text.split(/\s+/)[0], false);
}

/* ── days-as-rows grid, placed in 2D ──
 * Columns come from the header (period numbers, times, or both); rows come
 * from the day labels' vertical positions. Every word is then dropped into
 * the (row, column) cell its bounding box sits in, so tall cells, labels
 * centred in their row and multi-line cell text all land in the right place.
 */

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };

/** "1", "P3", "Period 4", "2nd", "IV" → period number. */
export function parsePeriodNumber(s: string): number | null {
  const m = /^(?:p(?:eriod)?\.?\s*)?(\d{1,2}|[ivxl]{1,4})(?:st|nd|rd|th)?\.?$/i.exec(s.trim());
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : ROMAN[m[1].toLowerCase().replace(/l/g, "i")];
  return n && n >= 1 && n <= 14 ? n : null;
}

interface HeaderToken {
  kind: "n" | "range" | "single";
  center: number;
  y: number;
  n?: number;
  start?: string;
  end?: string;
  t?: number;
}

function headerTokens(row: Row): HeaderToken[] {
  const out: HeaderToken[] = [];
  const timeOnly = (t: string) => letters(t.replace(/[ap]\.?\s?m\.?/gi, "").replace(/\b(to|till)\b/gi, "")) < 3;
  for (const c of explodeHeaderCells(row.cells)) {
    const base = { center: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 };
    const n = parsePeriodNumber(c.text);
    if (n !== null) {
      out.push({ ...base, kind: "n", n });
      continue;
    }
    // "1  09:00-09:50" read as one cell.
    const lead = /^(\S+)\s+(.+)$/.exec(c.text);
    const ln = lead ? parsePeriodNumber(lead[1]) : null;
    const rest = lead && ln !== null ? lead[2] : c.text;
    if (ln !== null) out.push({ ...base, kind: "n", n: ln });
    const ranges = findTimeRanges(rest);
    if (ranges.length === 1 && timeOnly(rest)) {
      out.push({ ...base, kind: "range", start: ranges[0].startTime, end: ranges[0].endTime });
      continue;
    }
    const singles = findSingleTimes(rest);
    if (singles.length === 1 && timeOnly(rest)) out.push({ ...base, kind: "single", t: singles[0] });
  }
  return out;
}

/** The longest left-to-right run of increasing period numbers (drops stray digits). */
function increasingNumbers(tokens: HeaderToken[]): HeaderToken[] {
  const ns = tokens.filter((t) => t.kind === "n").sort((a, b) => a.center - b.center);
  const best: HeaderToken[][] = [];
  ns.forEach((t, i) => {
    let b: HeaderToken[] = [];
    for (let j = 0; j < i; j++) if (ns[j].n! < t.n! && best[j].length > b.length) b = best[j];
    best.push([...b, t]);
  });
  return best.reduce<HeaderToken[]>((a, b) => (b.length > a.length ? b : a), []);
}

export interface Anchor {
  center: number;
  number: number | null;
  range: { start: string; end: string } | null;
  singles: { t: number; y: number }[];
}

function buildAnchors(tokens: HeaderToken[]): { anchors: Anchor[]; spacing: number } | null {
  const ns = increasingNumbers(tokens);
  const ranges = tokens.filter((t) => t.kind === "range");
  const singles = tokens.filter((t) => t.kind === "single");
  const primary = ns.length >= 3 ? ns : ranges.length >= 2 ? ranges : singles.length >= 3 ? singles : null;
  if (!primary) return null;
  const sorted = [...primary].sort((a, b) => a.center - b.center);
  // With numbers, a gap of two periods counts as two steps ("1 … 3" when 2 was unreadable).
  const steps = sorted.slice(1).map((t, i) => (t.center - sorted[i].center) / (t.kind === "n" ? Math.max(1, t.n! - sorted[i].n!) : 1));
  const spacing = median(steps) || 1;
  const toAnchor = (t: HeaderToken): Anchor => ({
    center: t.center,
    number: t.kind === "n" ? t.n! : null,
    range: t.kind === "range" ? { start: t.start!, end: t.end! } : null,
    singles: t.kind === "single" ? [{ t: t.t!, y: t.y }] : [],
  });
  const anchors = sorted.map(toAnchor);
  for (const t of tokens) {
    if (primary.includes(t)) continue;
    const a = anchors.reduce((b, x) => (Math.abs(x.center - t.center) < Math.abs(b.center - t.center) ? x : b));
    const d = Math.abs(a.center - t.center);
    if (d <= spacing * 0.45) {
      if (t.kind === "range" && !a.range) a.range = { start: t.start!, end: t.end! };
      else if (t.kind === "single") a.singles.push({ t: t.t!, y: t.y });
      else if (t.kind === "n" && a.number === null) a.number = t.n!;
    } else if (d >= spacing * 0.6 && t.kind !== "n") anchors.push(toAnchor(t));
  }
  anchors.sort((a, b) => a.center - b.center);
  // A period whose number and time were both unreadable leaves a double-width gap: put it back.
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (a.number === null || b.number === null) continue;
    const k = b.number - a.number;
    const ratio = (b.center - a.center) / spacing;
    if (k >= 2 && Math.abs(ratio - k) < 0.35 * k) {
      const fill = Array.from({ length: k - 1 }, (_, j) => ({ center: a.center + ((b.center - a.center) * (j + 1)) / k, number: a.number! + j + 1, range: null, singles: [] }));
      anchors.splice(i + 1, 0, ...fill);
      i += k - 1;
    }
  }
  anchors.forEach((a, i) => {
    if (a.number === null && anchors[i - 1]?.number != null) a.number = anchors[i - 1].number! + 1;
  });
  return { anchors, spacing };
}

/** Period times for each anchor, filling unreadable ones from their neighbours (and saying so). */
export function anchorPeriods(anchors: Anchor[]): DraftPeriod[] {
  const raw = anchors.map((a) => {
    if (a.range) return { s: timeToMinutes(a.range.start), e: timeToMinutes(a.range.end) as number | null };
    const ss = [...a.singles].sort((x, y) => x.y - y.y).map((x) => x.t);
    if (ss.length >= 2 && ss[1] > ss[0]) return { s: ss[0] as number | null, e: ss[1] as number | null };
    return { s: ss.length ? ss[0] : null, e: null };
  });
  const startsOnly = !raw.some((r) => r.s !== null && r.e !== null) && raw.some((r) => r.s !== null);
  const known = raw.filter((r) => r.s !== null && r.e !== null).map((r) => r.e! - r.s!);
  const starts = raw.map((r) => r.s).filter((s): s is number => s !== null);
  const typical = median(known) || median(starts.slice(1).map((s, i) => s - starts[i])) || 0;
  const out = raw.map((r) => ({ ...r, note: null as string | null }));
  out.forEach((r, i) => {
    const prev = out[i - 1];
    const next = raw[i + 1];
    if (r.s === null && prev?.e != null) {
      r.s = prev.e;
      r.note = "Time not readable — start assumed from the previous period";
    }
    if (r.e === null && next?.s != null) {
      r.e = next.s;
      if (!startsOnly) r.note = r.note ?? "End time not readable — assumed from the next period";
    }
    if (r.e === null && r.s !== null && typical) {
      r.e = r.s + typical;
      if (!startsOnly) r.note = r.note ?? "End time not readable — guessed";
    }
    if (r.s === null && r.e !== null && typical) {
      r.s = r.e - typical;
      r.note = r.note ?? "Start time not readable — guessed";
    }
  });
  return out.map((r, i) => ({
    startTime: r.s !== null ? fmt(r.s) : "",
    endTime: r.s !== null && r.e !== null && r.e > r.s ? fmt(r.e) : "",
    label: anchors[i].number !== null ? String(anchors[i].number) : undefined,
    note: r.note,
  }));
}

interface GridHeader {
  anchors: Anchor[];
  spacing: number;
  bottom: number;
  lastRow: number;
}

/** First run of rows near the top that reads as a period header: numbers, time ranges or start times. */
function findGridHeader(rows: Row[], lineH: number): GridHeader | null {
  for (let i = 0; i < rows.length; i++) {
    const t0 = headerTokens(rows[i]);
    const strong = increasingNumbers(t0).length >= 3 || t0.filter((t) => t.kind === "range").length >= 2 || t0.filter((t) => t.kind === "single").length >= 3;
    if (!strong || dayLedRow(rows[i])) continue;
    let tokens = t0;
    let first = i;
    let last = i;
    // Rows just above/below with more header bits (tiny times under the numbers, or numbers above the times).
    for (let j = i - 1; j >= 0 && rows[i].y - rows[j].y <= lineH * 3.5; j--) {
      const tj = headerTokens(rows[j]);
      if (tj.length < 2) break;
      tokens = tokens.concat(tj);
      first = j;
    }
    for (let j = i + 1; j < rows.length && rows[j].y - rows[i].y <= lineH * 3.5; j++) {
      if (dayLedRow(rows[j])) break;
      const tj = headerTokens(rows[j]);
      if (tj.length < 2) continue;
      tokens = tokens.concat(tj);
      last = j;
    }
    const built = buildAnchors(tokens);
    if (!built) continue;
    const bottom = Math.max(...rows.slice(first, last + 1).flatMap((r) => r.cells.map((c) => c.y1)));
    return { ...built, bottom, lastRow: last };
  }
  return null;
}

/** Image-space probe queries for straightened (deskewed) coordinates. */
function adaptProbe(p: GridProbe | undefined, skew: number): GridProbe | undefined {
  if (!p || !skew) return p;
  const shift = (box: OcrBox) => {
    const d = (skew * (box.x0 + box.x1)) / 2;
    return { ...box, y0: box.y0 + d, y1: box.y1 + d };
  };
  return {
    verticalRule: (a, b, y0, y1) => {
      const d = (skew * (a + b)) / 2;
      return p.verticalRule(a, b, y0 + d, y1 + d);
    },
    horizontalRule: (a, b, x0, x1) => {
      const d = (skew * (x0 + x1)) / 2;
      const r = p.horizontalRule(a + d, b + d, x0, x1);
      return { y: r.y - d, coverage: r.coverage };
    },
    background: (box) => p.background(shift(box)),
    diagonal: (box) => p.diagonal(shift(box)),
  };
}

interface Band {
  day: DayName;
  guessed: boolean;
  reason: string | null;
  yc: number;
  top: number;
  bottom: number;
}

const wx = (w: OcrWord) => (w.bbox.x0 + w.bbox.x1) / 2;
const wy = (w: OcrWord) => (w.bbox.y0 + w.bbox.y1) / 2;

/** One band per day label; unreadable or missing labels are inferred from the even row spacing. */
function rowBands(words: OcrWord[], labelEdge: number, headerBottom: number, xRange: [number, number], spacing: number, probe: GridProbe | undefined): Band[] {
  // Whole lines, so an unreadable label can be judged by what sits beside it.
  const labelLines = groupRows(words.filter((w) => wy(w) > headerBottom))
    .map((ws) => {
      const data = splitCells(ws.filter((w) => wx(w) >= labelEdge));
      return {
        text: splitCells(ws.filter((w) => wx(w) < labelEdge)).map((c) => c.text).join(" ").trim(),
        yc: median(ws.map(wy)),
        // A real table row has several separate cells; a caption ("Class Teacher: …", a legend) doesn't.
        rowLike: data.length >= 2 && !looksLikeCaption(data, spacing) && !ws.some((w) => /[A-Za-z]:$/.test(w.text)),
      };
    })
    .filter((l) => l.text);
  const cands = labelLines.map((l) => ({ ...l, hit: isHeaderWord(l.text) ? null : (parseDay(l.text) ?? parseDay(l.text.split(/\s+/)[0])) }));
  const labels: { day: DayName; yc: number; guessed: boolean; reason: string | null }[] = [];
  for (const c of cands) if (c.hit && !labels.some((l) => l.day === c.hit!.day)) labels.push({ day: c.hit.day, yc: c.yc, guessed: c.hit.fuzzy, reason: c.hit.fuzzy ? `Read “${c.text}”` : null });
  if (!labels.length) return [];
  labels.sort((a, b) => a.yc - b.yc);
  const di = (d: DayName) => DAYS.indexOf(d);
  const steps = labels.slice(1).map((l, i) => (l.yc - labels[i].yc) / Math.max(1, di(l.day) - di(labels[i].day)));
  const sp = median(steps.filter((s) => s > 0)) || Math.max(1, (labels[0].yc - headerBottom) * 2);

  // Unreadable labels ("Tnrsdy", "W3dn") that sit on the row rhythm.
  const first = labels[0].yc;
  const last = labels[labels.length - 1].yc;
  for (const c of cands) {
    if (c.hit || !c.rowLike || letters(c.text) < 2 || c.text.length > 12 || c.text.includes(":") || isHeaderWord(c.text)) continue;
    if (c.yc < first - sp * 1.6 || c.yc > last + sp * 1.6) continue;
    const ref = labels.reduce((b, l) => (Math.abs(l.yc - c.yc) < Math.abs(b.yc - c.yc) ? l : b));
    const k = Math.round((c.yc - ref.yc) / sp);
    const day = DAYS[di(ref.day) + k];
    if (k === 0 || !day || Math.abs((c.yc - ref.yc) / sp - k) > 0.3 || labels.some((l) => l.day === day)) continue;
    labels.push({ day, yc: c.yc, guessed: true, reason: `Couldn’t read the day (“${c.text}”)` });
  }
  labels.sort((a, b) => a.yc - b.yc);
  // A label that wasn't read at all leaves a double-height gap between its neighbours.
  for (let i = 0; i < labels.length - 1; i++) {
    const a = labels[i];
    const b = labels[i + 1];
    const k = di(b.day) - di(a.day);
    const ratio = (b.yc - a.yc) / sp;
    if (k < 2 || Math.abs(ratio - k) > 0.3 * k) continue;
    for (let j = 1; j < k; j++) {
      const yc = a.yc + ((b.yc - a.yc) * j) / k;
      if (!words.some((w) => wx(w) >= labelEdge && Math.abs(wy(w) - yc) < sp / 2)) continue;
      labels.splice(i + j, 0, { day: DAYS[di(a.day) + j], yc, guessed: true, reason: "Day label not readable — assumed from the row order" });
    }
    i += k - 1;
  }

  const snap = (from: number, to: number, fallback: number) => {
    const r = probe?.horizontalRule(from, to, xRange[0], xRange[1]);
    return r && r.coverage >= 0.35 ? r.y : fallback;
  };
  const edges = labels.slice(1).map((l, i) => {
    const mid = (labels[i].yc + l.yc) / 2;
    return snap(mid - sp * 0.3, mid + sp * 0.3, mid);
  });
  const top = Math.max(headerBottom, snap(labels[0].yc - sp * 0.8, labels[0].yc - sp * 0.2, labels[0].yc - sp / 2));
  const bottom = snap(last + sp * 0.2, last + sp * 0.8, labels[labels.length - 1].yc + sp / 2);
  return labels.map((l, i) => ({ ...l, top: i === 0 ? top : edges[i - 1], bottom: i === labels.length - 1 ? bottom : edges[i] }));
}

interface Block {
  lines: Cell[];
  x0: number;
  x1: number;
  bx0: number;
  bx1: number;
  y0: number;
  y1: number;
  text: string;
}

/** Joins the text lines of one table cell (subject, room, teacher…) into a block. */
function textBlocks(words: OcrWord[], spacing: number, lineH: number): Block[] {
  const cells = groupRows(words).flatMap(splitCells);
  const parent = cells.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < cells.length; i++)
    for (let j = i + 1; j < cells.length; j++) {
      const a = cells[i];
      const b = cells[j];
      const [up, lo] = a.y0 <= b.y0 ? [a, b] : [b, a];
      if (Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < lineH * 0.5) continue; // same line: separate cells
      const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const near = Math.abs((a.x0 + a.x1) / 2 - (b.x0 + b.x1) / 2) < spacing * 0.35;
      if (lo.y0 - up.y1 <= lineH && (overlap > 0 || near)) parent[find(i)] = find(j);
    }
  const groups = new Map<number, Cell[]>();
  cells.forEach((c, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), c]));
  return [...groups.values()].map((cs) => {
    const lines = cs.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    return {
      lines,
      x0: Math.min(...lines.map((c) => c.x0)),
      x1: Math.max(...lines.map((c) => c.x1)),
      bx0: Math.min(...lines.map((c) => c.bx0)),
      bx1: Math.max(...lines.map((c) => c.bx1)),
      y0: Math.min(...lines.map((c) => c.y0)),
      y1: Math.max(...lines.map((c) => c.y1)),
      text: lines.map((c) => c.text).join(" "),
    };
  });
}

const subjectLike = (b: Block) =>
  b.lines.some((l) => {
    const t = normalizeLab(fixLetters(l.text));
    return !isDetailLine(t) && !/^\W*lab\W*$/i.test(t) && letters(cleanSubject(t)) >= 2;
  });
const colourDist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const whitish = (c: number[]) => Math.min(...c) > 225 && Math.max(...c) - Math.min(...c) < 20;

function daysAsRowsGrid(words: OcrWord[], rows: Row[], lineH: number, probe: GridProbe | undefined): { periods: DraftPeriod[]; builders: Builder[] } | null {
  // ── columns ──
  let periods: DraftPeriod[];
  let centers: number[];
  let spacing: number;
  let headerBottom: number;
  const header = findGridHeader(rows, lineH);
  if (header) {
    periods = anchorPeriods(header.anchors);
    centers = header.anchors.map((a) => a.center);
    spacing = header.spacing;
    headerBottom = header.bottom;
  } else {
    // No readable header: the widest day row defines the columns; times left blank for the user.
    const dayRows = rows.filter((r) => dayLedRow(r) && r.cells.length >= 3);
    if (!dayRows.length) return null;
    const widest = dayRows.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
    const c = columnsOf(widest.cells.slice(1));
    centers = c.cols.map((x) => x.center);
    spacing = c.spacing;
    periods = centers.map(() => ({ startTime: "", endTime: "" }));
    headerBottom = Math.min(...dayRows[0].cells.map((x) => x.y0)) - lineH;
  }
  const n = centers.length;
  const tableBottom = Math.max(...words.map((w) => w.bbox.y1));
  const ruleNear = (from: number, to: number, y0: number, y1: number) => probe?.verticalRule(Math.min(from, to), Math.max(from, to), y0, y1);
  // Column edges: midway between centres, or snapped to the real vertical rule when the probe sees one.
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < n; i++) {
    const lo = i > 0 ? centers[i - 1] : centers[i] - spacing;
    const hi = i < n - 1 ? centers[i + 1] : centers[i] + spacing;
    const lMid = i > 0 ? (lo + centers[i]) / 2 : centers[i] - spacing / 2;
    const rMid = i < n - 1 ? (centers[i] + hi) / 2 : centers[i] + spacing / 2;
    const l = ruleNear(Math.max(centers[i] - spacing * 0.8, lo + spacing * 0.3), centers[i] - spacing * 0.3, headerBottom, tableBottom);
    const r = ruleNear(centers[i] + spacing * 0.3, Math.min(centers[i] + spacing * 0.8, hi - spacing * 0.3), headerBottom, tableBottom);
    left.push(l && l.coverage > 0.25 ? l.x : lMid);
    right.push(r && r.coverage > 0.25 ? r.x : rMid);
  }
  // The text-only fallback for the label edge matches the line-based layouts.
  const labelEdge = Math.min(left[0], centers[0] - spacing / 2);

  // ── rows ──
  const bands = rowBands(words, labelEdge, headerBottom, [left[0], right[n - 1]], spacing, probe);
  if (!bands.length) return null;

  // Is this a ruled grid? Then a missing rule between two cells means they're merged.
  const tTop = bands[0].top;
  const tBottom = bands[bands.length - 1].bottom;
  const boundaryCov = probe ? centers.slice(1).map((_, i) => ruleNear(right[i] - spacing * 0.1, left[i + 1] + spacing * 0.1, tTop, tBottom)?.coverage ?? 0) : [];
  const ruled = probe ? median(boundaryCov) >= 0.5 : false;
  const colOf = (x: number) => {
    for (let i = 0; i < n; i++) if (x >= left[i] && x <= right[i]) return i;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(centers[i] - x) < Math.abs(centers[best] - x)) best = i;
    return best;
  };
  const cellBox = (i: number, b: Band): OcrBox => ({ x0: left[i], x1: right[i], y0: b.top, y1: b.bottom });

  const builders: Builder[] = bands.map((band) => {
    const h = band.bottom - band.top;
    const inBand = words.filter((w) => wx(w) >= labelEdge && wy(w) > band.top && wy(w) <= band.bottom);
    const blocks = textBlocks(inBand, spacing, lineH);
    // Where does each block go?
    const placed = blocks.map((b) => {
      const mid = (b.x0 + b.x1) / 2;
      const fromBorders = b.bx0 !== b.x0 || b.bx1 !== b.x1;
      let cols = fromBorders || b.x1 - b.x0 > spacing * 1.3 ? assignColumns(b, centers.map((c) => ({ center: c, x0: c, x1: c })), spacing) : [colOf(mid)];
      if (cols.length === 1 && LAB_RE.test(normalizeLab(b.text))) cols = assignColumns(b, centers.map((c) => ({ center: c, x0: c, x1: c })), spacing);
      return { b, cols, lab: LAB_RE.test(normalizeLab(b.text)) };
    });
    const occupied = new Array(n).fill(0);
    placed.forEach((p) => p.cols.forEach((c) => occupied[c]++));
    const meta: (CellMeta | undefined)[] = new Array(n).fill(undefined);
    const merged = (i: number, j: number) => {
      if (!probe) return false;
      const [a, z] = i < j ? [i, j] : [j, i];
      const cov = ruleNear(right[a] - spacing * 0.1, left[z] + spacing * 0.1, band.top + h * 0.2, band.bottom - h * 0.2)?.coverage ?? 1;
      const ca = probe.background(cellBox(a, band));
      const cz = probe.background(cellBox(z, band));
      if (ruled) return cov < 0.25 && !(ca && cz && colourDist(ca, cz) > 45);
      return !!ca && !!cz && !whitish(ca) && colourDist(ca, cz) < 25;
    };
    // Grow merged blocks (labs over 2–3 periods) into empty neighbours with no rule between them.
    for (const p of placed) {
      if (!subjectLike(p.b)) continue;
      let lo = Math.min(...p.cols);
      let hi = Math.max(...p.cols);
      while (hi - lo < 3 && lo > 0 && occupied[lo - 1] === 0 && merged(lo - 1, lo)) lo--;
      while (hi - lo < 3 && hi < n - 1 && occupied[hi + 1] === 0 && merged(hi, hi + 1)) hi++;
      const grown = lo < Math.min(...p.cols) || hi > Math.max(...p.cols);
      for (let c = lo; c <= hi; c++) if (!p.cols.includes(c)) occupied[c]++;
      p.cols = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
      if (grown && !p.lab) for (const c of p.cols) meta[c] = { flag: "low", reason: `Looks like one block over ${p.cols.length} periods — check` };
      if (!probe && p.lab && p.cols.length === 1 && (occupied[lo - 1] === 0 || occupied[hi + 1] === 0))
        meta[lo] = { flag: "low", reason: "Lab — check how many periods it covers" };
    }

    const cells: Part[][] = Array.from({ length: n }, () => []);
    for (let c = 0; c < n; c++) {
      const here = placed.filter((p) => p.cols.includes(c)).map((p) => p.b).sort((a, b) => a.y0 - b.y0);
      const subs = here.filter(subjectLike);
      const toParts = (bs: Block[]) => bs.flatMap((b) => b.lines).sort((a, b) => a.y0 - b.y0).map((l) => ({ text: l.text, conf: l.conf }));
      // Two subjects in one cell, one above the other (diagonal or horizontal split). With pixels to
      // look at, insist on the dividing line; otherwise on the halves sitting in opposite corners —
      // a room line centred under the subject is not a second subject.
      const box = cellBox(c, band);
      const xc = (b: Block) => (b.x0 + b.x1) / 2;
      const second = subs.slice(1).find((s) => (s.y0 + s.y1) / 2 - (subs[0].y0 + subs[0].y1) / 2 > h * 0.2);
      const divided =
        second &&
        (probe
          ? probe.diagonal(box) || probe.horizontalRule(box.y0 + h * 0.3, box.y1 - h * 0.3, box.x0 + (box.x1 - box.x0) * 0.1, box.x1 - (box.x1 - box.x0) * 0.1).coverage > 0.6
          : Math.abs(xc(second) - xc(subs[0])) > (box.x1 - box.x0) * 0.2);
      if (subs.length >= 2 && second && divided) {
        const firstGroup = here.filter((b) => b !== second && (b.y0 + b.y1) / 2 < (second.y0 + second.y1) / 2 - lineH * 0.3);
        const secondGroup = here.filter((b) => !firstGroup.includes(b));
        cells[c] = toParts(firstGroup);
        meta[c] = { altParts: toParts(secondGroup), flag: "low", reason: "split" };
      } else {
        cells[c] = toParts(here);
        if (subs.length === 1 && probe?.diagonal(cellBox(c, band)))
          meta[c] = { flag: "low", reason: "This cell is split in two — only one half was readable" };
        if (!subs.length && probe) {
          // Colour-coded timetables shade class cells; free periods stay white (or grey for breaks).
          const bg = probe.background(cellBox(c, band));
          if (bg && !whitish(bg) && Math.max(...bg) - Math.min(...bg) > 18) meta[c] = { missing: true, reason: "This cell is shaded like a class, but no text could be read" };
        }
      }
    }
    return { day: band.day, dayGuessed: band.guessed, dayReason: band.reason, cells, meta };
  });
  return { periods, builders };
}

function daysAsColumns(rows: Row[], headerAt: number): { periods: DraftPeriod[]; builders: Builder[] } {
  const headerCells = explodeHeaderCells(rows[headerAt].cells)
    .map((c) => ({ c, hit: parseDay(c.text) }))
    .filter((x): x is { c: Cell; hit: DayHit } => !!x.hit);
  const { cols, spacing, labelEdge } = columnsOf(headerCells.map((x) => x.c));
  const order = [...headerCells].sort((a, b) => (a.c.x0 + a.c.x1) / 2 - (b.c.x0 + b.c.x1) / 2);
  const periods: DraftPeriod[] = [];
  const grid: Part[][][] = order.map(() => []); // [dayCol][period][parts]
  let continuation = 0;
  for (let r = headerAt + 1; r < rows.length; r++) {
    const row = rows[r];
    const label = row.cells.filter((c) => (c.x0 + c.x1) / 2 < labelEdge);
    const data = row.cells.filter((c) => (c.x0 + c.x1) / 2 >= labelEdge);
    const range = label.map((c) => findTimeRanges(c.text)[0]).find(Boolean);
    if (range) {
      periods.push({ startTime: range.startTime, endTime: range.endTime });
      grid.forEach((g) => g.push([]));
      continuation = 0;
    } else if (!periods.length || ++continuation > 2 || looksLikeCaption(data, spacing)) continue;
    const p = periods.length - 1;
    for (const c of data) for (const i of assignColumns(c, cols, spacing)) grid[i][p].push({ text: c.text, conf: c.conf });
  }
  return {
    periods,
    builders: order.map((x, i) => ({ day: x.hit.day, dayGuessed: x.hit.fuzzy, dayReason: x.hit.fuzzy ? `Read “${x.c.text}”` : null, cells: grid[i] })),
  };
}

/** "MONDAY" on its own line, then "9:00-10:00 Mathematics" lines, or everything on one line. */
function listLayout(rows: Row[]): { periods: DraftPeriod[]; builders: Builder[] } {
  interface Entry {
    day: DayName;
    dayFuzzy: boolean;
    range: TimeRange;
    parts: Part[];
    row: number;
  }
  const entries: Entry[] = [];
  let day: DayHit | null = null;
  let pending: { range: TimeRange; row: number } | null = null;
  rows.forEach((row, ri) => {
    for (const cell of row.cells) {
      let text = cell.text;
      const whole = parseDay(text.replace(/[:.\-–]+$/, ""));
      if (whole) {
        day = whole;
        pending = null;
        continue;
      }
      const lead = /^(\S+)\s+(.*)$/.exec(text);
      const leadDay = lead ? parseDay(lead[1].replace(/[:.\-–]+$/, ""), false) : null;
      if (lead && leadDay) {
        day = leadDay;
        text = lead[2];
      }
      const ranges = findTimeRanges(text);
      if (ranges.length) {
        // "9-10 Maths 10-11 Physics" → text between ranges belongs to the range before it.
        ranges.forEach((r, k) => {
          const after = text.slice(r.index + r.length, ranges[k + 1]?.index ?? text.length);
          const before = k === 0 ? text.slice(0, r.index) : "";
          const subj = letters(after) >= 2 ? after : letters(before) >= 2 ? before : "";
          if (subj && day) entries.push({ day: day.day, dayFuzzy: day.fuzzy, range: r, parts: [{ text: subj, conf: cell.conf }], row: ri });
          else pending = { range: r, row: ri };
        });
        continue;
      }
      if (letters(text) < 2 || isHeaderWord(text)) continue;
      const p = pending as { range: TimeRange; row: number } | null;
      if (p && day && ri - p.row <= 1) {
        entries.push({ day: day.day, dayFuzzy: day.fuzzy, range: p.range, parts: [{ text, conf: cell.conf }], row: ri });
        pending = null;
      } else {
        const last = entries[entries.length - 1];
        if (last && ri - last.row === 1 && last.parts.length < 3) last.parts.push({ text, conf: cell.conf });
      }
    }
  });

  const keyOf = (r: { startTime: string; endTime: string }) => `${r.startTime}-${r.endTime}`;
  const periodKeys = [...new Set(entries.map((e) => keyOf(e.range)))].sort();
  const periods = periodKeys.map((k) => {
    const [startTime, endTime] = k.split("-");
    return { startTime, endTime };
  });
  const builders: Builder[] = [];
  for (const e of entries) {
    let b = builders.find((x) => x.day === e.day);
    if (!b) {
      b = { day: e.day, dayGuessed: e.dayFuzzy, dayReason: null, cells: periods.map(() => []) };
      builders.push(b);
    }
    b.cells[periodKeys.indexOf(keyOf(e.range))].push(...e.parts);
  }
  return { periods, builders };
}

/* ───────────────────────── main entry ───────────────────────── */

export function parseTimetableOcr(words: OcrWord[], opts: ParseOptions = {}): TimetableDraft {
  const known = (opts.knownSubjects ?? []).map((s) => s.trim()).filter(Boolean);
  const input = words.filter((w) => w.text.trim());
  const alnum = input.reduce((n, w) => n + w.text.replace(/[^A-Za-z0-9]/g, "").length, 0);
  const { words: clean, skew } = deskew(input);
  const probe = adaptProbe(opts.probe, skew);
  const lineH = median(clean.map((w) => w.bbox.y1 - w.bbox.y0)) || 10;
  const rows: Row[] = groupRows(clean)
    .map((ws) => ({ cells: splitCells(ws), y: median(ws.map((w) => (w.bbox.y0 + w.bbox.y1) / 2)) }))
    .filter((r) => r.cells.length > 0);

  let layout: DraftLayout = "none";
  let built: { periods: DraftPeriod[]; builders: Builder[] } = { periods: [], builders: [] };

  const daysHeaderAt = rows.findIndex((r) => new Set(explodeHeaderCells(r.cells).map((c) => parseDay(c.text)?.day).filter(Boolean)).size >= 2);
  const grid = daysHeaderAt >= 0 && rows.slice(daysHeaderAt + 1).some((r) => r.cells[0] && findTimeRanges(r.cells[0].text).length) ? null : daysAsRowsGrid(clean, rows, lineH, probe);

  if (daysHeaderAt >= 0 && !grid) {
    layout = "days-as-columns";
    built = daysAsColumns(rows, daysHeaderAt);
  } else if (grid && grid.builders.length) {
    layout = "days-as-rows";
    built = grid;
  } else if (rows.some((r) => r.cells.some((c) => findTimeRanges(c.text).length))) {
    layout = "list";
    built = listLayout(rows);
  }

  let draftRows: DraftRow[] = built.builders.map((b) => ({
    day: b.day,
    dayGuessed: b.dayGuessed,
    dayReason: b.dayReason,
    cells: b.cells.map((parts, i) => finalizeCell(parts, known, b.meta?.[i])),
  }));

  // Drop periods nobody has a class in (lunch columns, empty trailing columns).
  const keep = built.periods.map((_, i) => draftRows.some((r) => r.cells[i]?.subject || r.cells[i]?.raw || r.cells[i]?.flag !== "ok"));
  const periods = built.periods.filter((_, i) => keep[i]);
  draftRows = draftRows.map((r) => ({ ...r, cells: r.cells.filter((_, i) => keep[i]) })).filter((r) => r.cells.some((c) => c.subject || c.raw || c.flag !== "ok"));

  if (!known.length) unifySpellings(draftRows);
  draftRows.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));

  const filled = draftRows.reduce((n, r) => n + r.cells.filter((c) => c.subject.trim()).length, 0);
  const flagged = draftRows.reduce((n, r) => n + r.cells.filter((c) => c.flag !== "ok").length + (r.dayGuessed ? 1 : 0), 0);
  return {
    layout: filled ? layout : "none",
    periods,
    rows: draftRows,
    filled,
    flagged,
    nearlyEmpty: filled === 0 || (filled < 2 && alnum < 25),
  };
}

/** One or two OCR slips apart ("Physlcs" / "Physics"), and both or neither a lab. */
function sameSpelling(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  const longest = Math.max(x.length, y.length);
  if (x === y || longest < 5 || LAB_RE.test(x) !== LAB_RE.test(y)) return false;
  // "OS Lab" vs "DS Lab": one letter apart, but short codes that differ are different subjects.
  const base = (t: string) => t.replace(new RegExp(LAB_RE.source, "gi"), "").replace(/\s+/g, "");
  if (Math.min(base(x).length, base(y).length) < 5) return false;
  return 1 - levenshtein(x, y) / longest >= 0.8 || nameSimilarity(a, b) >= 0.9;
}

/** Without a subject list, make "Physics" and "Physlcs" the same subject. The spelling read most often, and most confidently, wins. */
function unifySpellings(rows: DraftRow[]) {
  // "Os" / "OS" / "os": one spelling per subject — the most common, then the most capitalised.
  const byKey = new Map<string, Map<string, number>>();
  for (const r of rows)
    for (const c of r.cells)
      if (c.subject) {
        const k = subjectKey(c.subject);
        const m = byKey.get(k) ?? new Map<string, number>();
        m.set(c.subject, (m.get(c.subject) ?? 0) + 1);
        byKey.set(k, m);
      }
  const caps = (x: string) => x.replace(/[^A-Z]/g, "").length;
  for (const r of rows)
    for (const c of r.cells) {
      const variants = c.subject ? byKey.get(subjectKey(c.subject)) : undefined;
      if (variants && variants.size > 1) c.subject = [...variants.entries()].sort((a, b) => b[1] - a[1] || caps(b[0]) - caps(a[0]))[0][0];
    }

  const score = new Map<string, number>();
  for (const r of rows) for (const c of r.cells) if (c.subject) score.set(c.subject, (score.get(c.subject) ?? 0) + (c.flag === "ok" ? 1 : 0.5));

  // "EM-III" also read as "EM-I" / "EM-IN": one course per stem in a single timetable. A spelling seen twice
  // as often wins; otherwise the longest numeral, because OCR drops thin strokes ("III" → "I") but doesn't add them.
  const numeral = (x: string) => /^(.*?\S)[-\s]([IVXNl1|]{1,4})$/.exec(x);
  const numeralStem = (x: string) => numeral(x)?.[1].toLowerCase() ?? null;
  const winner = (variants: string[]) => {
    const byScore = [...variants].sort((a, b) => score.get(b)! - score.get(a)!);
    if (byScore.length > 1 && score.get(byScore[0])! >= 2 * score.get(byScore[1])!) return byScore[0];
    return [...variants].sort((a, b) => numeral(b)![2].length - numeral(a)![2].length || score.get(b)! - score.get(a)!)[0];
  };
  for (const r of rows)
    for (const c of r.cells) {
      const st = c.subject ? numeralStem(c.subject) : null;
      if (!st) continue;
      const variants = [...score.keys()].filter((n) => numeralStem(n) === st && LAB_RE.test(n) === LAB_RE.test(c.subject));
      const rival = variants.length > 1 ? winner(variants) : null;
      if (rival && rival !== c.subject) {
        c.reason = `Read “${c.subject}” — assumed ${rival}`;
        c.flag = c.flag === "unrecognised" ? "unrecognised" : "low";
        c.subject = rival;
      }
    }
  const names = [...score.keys()].sort((a, b) => score.get(b)! - score.get(a)! || b.length - a.length);
  const canon = new Map<string, string>();
  for (const n of names) {
    const target = [...new Set(canon.values())].find((c) => subjectKey(c) !== subjectKey(n) && sameSpelling(n, c));
    canon.set(n, target ?? n);
  }
  for (const r of rows)
    for (const c of r.cells) {
      const to = canon.get(c.subject);
      if (to && to !== c.subject) {
        if (c.flag === "ok") {
          c.flag = "low";
          c.reason = `Read “${c.subject}” — assumed ${to}`;
        }
        c.subject = to;
      }
    }
}

/* ───────────────────────── back to the app model ───────────────────────── */

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface DraftValidation {
  /** Per period: why its times can't be saved, or null. Only periods that hold a class are checked. */
  periodErrors: (string | null)[];
  /** Per period: times that save fine but look misread (odd length, overlaps its neighbour). */
  periodWarnings: (string | null)[];
  blocking: boolean;
}

export function validateDraft(draft: Pick<TimetableDraft, "periods" | "rows">): DraftValidation {
  const periodErrors = draft.periods.map((p, i) => {
    if (!draft.rows.some((r) => r.cells[i]?.subject.trim())) return null;
    if (!HHMM_RE.test(p.startTime) || !HHMM_RE.test(p.endTime)) return "Add start and end times";
    if (p.endTime <= p.startTime) return "Ends before it starts";
    return null;
  });
  const ok = draft.periods.map((p) => HHMM_RE.test(p.startTime) && HHMM_RE.test(p.endTime) && p.endTime > p.startTime);
  const len = (p: DraftPeriod) => timeToMinutes(p.endTime) - timeToMinutes(p.startTime);
  const typical = median(draft.periods.filter((_, i) => ok[i]).map(len));
  const periodWarnings = draft.periods.map((p, i) => {
    if (!ok[i] || periodErrors[i]) return null;
    if (p.note) return p.note;
    const prev = draft.periods.slice(0, i).reverse().find((_, j) => ok[i - 1 - j]);
    if (prev && p.startTime < prev.endTime) return "Overlaps the previous period";
    // A column holding only labs is allowed to be long.
    const classes = draft.rows.map((r) => r.cells[i]?.subject.trim() ?? "").filter(Boolean);
    const lab = classes.length > 0 && classes.every((x) => LAB_RE.test(x));
    if (typical && !lab && Math.abs(len(p) - typical) > typical * 0.35) return `${len(p)} min — check the times`;
    return null;
  });
  return { periodErrors, periodWarnings, blocking: periodErrors.some(Boolean) };
}

/**
 * Converts the grid into the app's `TimetableSlot` shape. Back-to-back cells
 * of the same lab become one slot whose `lectureWeight` is the number of
 * periods it covers, matching how labs are entered by hand.
 */
export function draftToSlots(draft: Pick<TimetableDraft, "periods" | "rows">): Omit<TimetableSlot, "id">[] {
  const valid = draft.periods.map((p) => HHMM_RE.test(p.startTime) && HHMM_RE.test(p.endTime) && p.endTime > p.startTime);
  const durations = draft.periods.filter((_, i) => valid[i]).map((p) => timeToMinutes(p.endTime) - timeToMinutes(p.startTime));
  const typical = median(durations) || 60;
  const out: Omit<TimetableSlot, "id">[] = [];
  for (const row of draft.rows) {
    for (let i = 0; i < draft.periods.length; i++) {
      const subject = row.cells[i]?.subject.trim();
      if (!subject || !valid[i]) continue;
      let j = i;
      // Explicitly joined cells (merged blocks / same-colour neighbours from the colour grid scan).
      while (j + 1 < draft.periods.length && valid[j + 1] && row.cells[j]?.joinNext && subjectKey(row.cells[j + 1]?.subject ?? "") === subjectKey(subject)) j++;
      if (j === i && LAB_RE.test(subject)) {
        while (
          j + 1 < draft.periods.length &&
          valid[j + 1] &&
          subjectKey(row.cells[j + 1]?.subject ?? "") === subjectKey(subject) &&
          timeToMinutes(draft.periods[j + 1].startTime) - timeToMinutes(draft.periods[j].endTime) <= 15 &&
          draft.periods[j + 1].startTime >= draft.periods[j].endTime
        )
          j++;
      }
      const start = draft.periods[i].startTime;
      const end = draft.periods[j].endTime;
      const span = j - i + 1;
      const weight = LAB_RE.test(subject) ? Math.max(span, Math.round((timeToMinutes(end) - timeToMinutes(start)) / typical)) : span;
      out.push({ day: row.day, subject, startTime: start, endTime: end, lectureWeight: Math.min(6, Math.max(1, weight)) });
      i = j;
    }
  }
  return out;
}
