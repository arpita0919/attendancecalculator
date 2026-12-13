/**
 * Reads an OCR'd college-ERP attendance table (#, Study Period, Course Name,
 * Group Name, Teacher Name, Lecture Attended, Lecture Delivered, Percentage)
 * into per-course counts, checks the numbers, and matches courses to the
 * user's existing subjects. Pure: no DOM, no Tesseract.
 *
 * Words are placed by position, not read as text lines: columns are anchored
 * on the header labels and split at the empty gutters between them; rows are
 * banded around each line that carries the attendance numbers, so a course
 * name wrapped onto two lines still lands in its row.
 */
import { bestMatch, nameSimilarity, splitCourseCode, subjectKey, uid } from "./attendance";
import { deskew, groupRows, median, splitCells, type OcrWord } from "./ocrLayout";
import type { CellFlag } from "./timetableOcr";
import { clearSample, isNA, isSampleLike, isSampleSubject } from "./dataMerge";
import type { SubjectRecord, TimetableSlot } from "./types";

export interface ErpRow {
  /** Course name as read (cleaned up, course code removed). */
  course: string;
  /** The course code that prefixed the name in the ERP ("26CSE0105"), if any. */
  code: string | null;
  attended: number | null;
  delivered: number | null;
  /** Percentage as the ERP printed it, if readable. */
  percent: number | null;
  flag: CellFlag;
  reason: string | null;
  /** A one-number fix that makes attended/delivered agree with the printed percentage. */
  suggestion: { field: "attended" | "delivered"; value: number } | null;
}

export interface ErpParse {
  rows: ErpRow[];
  /** Rows deliberately left out (N/A, totals), for the "we skipped…" note. */
  skipped: { course: string; reason: string }[];
  /** False when no column header was found and rows were read by their shape alone. */
  headerFound: boolean;
  nearlyEmpty: boolean;
}

/* ───────────────────────── numbers ───────────────────────── */

/** OCR digit confusions inside numeric tokens: O→0, l/I/|→1, S→5, B→8. */
function digitsOnly(s: string): string {
  return s.replace(/[Oo]/g, "0").replace(/[lI|!]/g, "1").replace(/[S$]/g, "5").replace(/B/g, "8");
}

export { isNA };

export function parseCount(s: string): number | null {
  const t = digitsOnly(s.trim()).replace(/[^\d]/g, "");
  if (!t || t.length > 4 || !/\d/.test(s)) return null;
  return Number(t);
}

export function parsePercent(s: string): number | null {
  let t = digitsOnly(s.trim()).replace(/%/g, "").replace(",", ".").replace(/[^\d.]/g, "");
  if (!t) return null;
  // A lost decimal point: "8000" for 80.00.
  if (!t.includes(".") && t.length >= 3) t = `${t.slice(0, t.length - 2)}.${t.slice(-2)}`;
  const v = Number(t);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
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

/** Sanity checks on one row: attended ≤ delivered, and the percentage agrees within 1 point. */
export function checkCounts(attended: number | null, delivered: number | null, percent: number | null): Pick<ErpRow, "flag" | "reason" | "suggestion"> {
  if (attended === null || delivered === null) return { flag: "unrecognised", reason: "Couldn’t read the lecture counts", suggestion: null };
  const pctOf = (a: number, d: number) => (d > 0 ? (a / d) * 100 : 0);
  // The fix closest (in digits) to what OCR read: usually one misread digit.
  const suggest = (): ErpRow["suggestion"] => {
    if (percent === null || delivered <= 0) return null;
    const options: { field: "attended" | "delivered"; value: number; cost: number }[] = [];
    const a2 = Math.round((percent * delivered) / 100);
    if (a2 <= delivered && Math.abs(pctOf(a2, delivered) - percent) <= 1 && a2 !== attended) options.push({ field: "attended", value: a2, cost: levenshtein(String(a2), String(attended)) });
    if (percent > 0) {
      const d2 = Math.round((attended * 100) / percent);
      if (d2 >= attended && d2 > 0 && Math.abs(pctOf(attended, d2) - percent) <= 1 && d2 !== delivered) options.push({ field: "delivered", value: d2, cost: levenshtein(String(d2), String(delivered)) });
    }
    options.sort((x, y) => x.cost - y.cost);
    return options[0] ? { field: options[0].field, value: options[0].value } : null;
  };
  if (attended > delivered) return { flag: "low", reason: `Attended (${attended}) is more than delivered (${delivered})`, suggestion: suggest() };
  if (percent !== null && delivered > 0) {
    const actual = pctOf(attended, delivered);
    if (Math.abs(actual - percent) > 1)
      return { flag: "low", reason: `The ERP shows ${percent}% but ${attended}/${delivered} is ${actual.toFixed(1)}%`, suggestion: suggest() };
  }
  return { flag: "ok", reason: null, suggestion: null };
}

/* ───────────────────────── header ───────────────────────── */

type ColKey = "num" | "period" | "course" | "group" | "teacher" | "attended" | "delivered" | "percent";

const KEYWORDS: Record<ColKey, string[]> = {
  num: ["#", "s.no", "sno", "sr", "sl", "no"],
  period: ["study", "period", "session", "semester", "term"],
  course: ["course", "subject", "paper"],
  group: ["group", "section", "batch"],
  teacher: ["teacher", "faculty", "instructor", "lecturer"],
  attended: ["attended", "present", "attend"],
  delivered: ["delivered", "conducted", "held", "total"],
  percent: ["percentage", "percent", "%", "attendance%"],
};

function keyOf(word: string): ColKey | null {
  const w = word.toLowerCase().replace(/[^a-z#%.]/g, "");
  if (!w) return null;
  for (const k of Object.keys(KEYWORDS) as ColKey[]) {
    for (const kw of KEYWORDS[k]) {
      if (w === kw) return k;
      if (kw.length >= 6 && w.length >= 5 && levenshtein(w, kw) <= 2) return k; // "Dellvered", "Percentaqe"
    }
  }
  return null;
}

interface Header {
  cols: { key: ColKey; x0: number; x1: number }[];
  bottom: number;
}

function findHeader(rows: OcrWord[][], lineH: number): Header | null {
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].some((w) => keyOf(w.text) === "course")) continue;
    // Header labels often wrap ("Lecture / Attended"), so look at neighbouring lines too.
    const yc = median(rows[i].map((w) => (w.bbox.y0 + w.bbox.y1) / 2));
    const zone = rows.filter((r) => Math.abs(median(r.map((w) => (w.bbox.y0 + w.bbox.y1) / 2)) - yc) <= lineH * 1.6).flat();
    const found = new Map<ColKey, { x0: number; x1: number }>();
    const take = (w: OcrWord, main: boolean) => {
      const k = keyOf(w.text);
      if (!k) return;
      // Short labels ("#", "No", "Total", "%") only count on the header line itself — "Roll No:" above isn't a column.
      const weak = /^(#|s\.?no|sno|sr|sl|no|total|%)$/i.test(w.text.toLowerCase().replace(/[^a-z#%.]/g, ""));
      if (!main && (weak || found.has(k))) return;
      if (k === "delivered" && /total/i.test(w.text) && found.has("delivered")) return;
      const prev = found.get(k);
      found.set(k, prev ? { x0: Math.min(prev.x0, w.bbox.x0), x1: Math.max(prev.x1, w.bbox.x1) } : { x0: w.bbox.x0, x1: w.bbox.x1 });
    };
    rows[i].forEach((w) => take(w, true));
    zone.filter((w) => !rows[i].includes(w)).forEach((w) => take(w, false));
    const numeric = ["attended", "delivered", "percent"].filter((k) => found.has(k as ColKey)).length;
    if (numeric < 2) continue;
    return {
      cols: [...found.entries()].map(([key, b]) => ({ key, ...b })).sort((a, b) => a.x0 - b.x0),
      bottom: Math.max(...zone.map((w) => w.bbox.y1)),
    };
  }
  return null;
}

/* ───────────────────────── course names ───────────────────────── */

const TOTAL_RE = /^(grand\s*)?(total|overall|aggregate|sum)\b/i;

export function cleanCourse(s: string): string {
  return s
    .replace(/(^|[-\s])([Il1|]*[Il][Il1|]*)(?=$|[\s)])/g, (m, pre, num) => (num.length <= 4 ? pre + "I".repeat(num.length) : m)) // "Mathematics-I1|" → "-III"
    .replace(/[|~_=<>«»"“”]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:-]+|[\s.,;:]+$/g, "")
    .trim();
}

/* ───────────────────────── main ───────────────────────── */

export function parseErpOcr(input: OcrWord[]): ErpParse {
  const { words } = deskew(input.filter((w) => w.text.trim()));
  const lineH = median(words.map((w) => w.bbox.y1 - w.bbox.y0)) || 10;
  const lines = groupRows(words);
  const header = findHeader(lines, lineH);
  const result = dropEmptyRows(header ? readWithHeader(words, lines, header, lineH) : readByShape(lines));
  return { ...result, headerFound: !!header, nearlyEmpty: result.rows.length === 0 && result.skipped.length === 0 };
}

/** A course row that can't be a real subject: no name, an "N/A" name, or nothing delivered yet. */
export function isEmptyCourse(r: { course: string; delivered: number | null }): boolean {
  return !r.course.trim() || isNA(r.course) || r.delivered === 0;
}

function dropEmptyRows(r: Omit<ErpParse, "headerFound" | "nearlyEmpty">): Omit<ErpParse, "headerFound" | "nearlyEmpty"> {
  const rows: ErpRow[] = [];
  const skipped = [...r.skipped];
  for (const row of r.rows) {
    if (!isEmptyCourse(row)) rows.push(row);
    else skipped.push({ course: row.course || "(no name)", reason: row.delivered === 0 ? "None delivered" : "N/A" });
  }
  return { rows, skipped };
}

const wy = (w: OcrWord) => (w.bbox.y0 + w.bbox.y1) / 2;
const wx = (w: OcrWord) => (w.bbox.x0 + w.bbox.x1) / 2;

function readWithHeader(words: OcrWord[], lines: OcrWord[][], header: Header, lineH: number): Omit<ErpParse, "headerFound" | "nearlyEmpty"> {
  const cols = header.cols;
  // First guess at column edges: each label's left edge. Good enough to find the data rows.
  const roughCol = (x: number) => {
    let k = 0;
    for (let i = 0; i < cols.length; i++) if (x >= cols[i].x0 - lineH * 0.6) k = i;
    return cols[k].key;
  };
  const isNumericLine = (ws: OcrWord[]) =>
    ws.filter((w) => {
      const k = roughCol(wx(w));
      return (k === "attended" || k === "delivered" || k === "percent") && (parseCount(w.text) !== null || isNA(w.text));
    }).length >= 2;
  const anchors = lines.filter((ws) => wy(ws[0]) > header.bottom && isNumericLine(ws)).map((ws) => median(ws.map(wy)));
  if (!anchors.length) return { rows: [], skipped: [] };
  const sp = median(anchors.slice(1).map((y, i) => y - anchors[i])) || lineH * 3;
  const top = header.bottom;
  const bottom = anchors[anchors.length - 1] + Math.min(sp / 2, lineH * 2);

  // Real column edges: the widest empty gutter between neighbouring columns, using only table words.
  const tableWords = words.filter((w) => wy(w) > top && wy(w) <= bottom);
  const edges: number[] = [];
  for (let i = 0; i < cols.length - 1; i++) {
    const from = Math.round((cols[i].x0 + cols[i].x1) / 2);
    const to = Math.round(Math.max(from + 1, cols[i + 1].x0 + (cols[i + 1].x1 - cols[i + 1].x0) * 0.25));
    const busy = new Uint8Array(to - from + 1);
    for (const w of tableWords) for (let x = Math.max(from, Math.round(w.bbox.x0)); x <= Math.min(to, Math.round(w.bbox.x1)); x++) busy[x - from] = 1;
    let best = { len: 0, mid: cols[i + 1].x0 - 2 };
    let run = -1;
    for (let k = 0; k <= busy.length; k++) {
      if (k < busy.length && !busy[k]) {
        if (run < 0) run = k;
      } else if (run >= 0) {
        if (k - run > best.len) best = { len: k - run, mid: from + (run + k) / 2 };
        run = -1;
      }
    }
    edges.push(best.mid);
  }
  const colOf = (x: number) => {
    let k = 0;
    while (k < edges.length && x > edges[k]) k++;
    return cols[k].key;
  };

  const rows: ErpRow[] = [];
  const skipped: ErpParse["skipped"] = [];
  anchors.forEach((y, i) => {
    const lo = i === 0 ? top : (anchors[i - 1] + y) / 2;
    const hi = i === anchors.length - 1 ? bottom : (y + anchors[i + 1]) / 2;
    const mine = tableWords.filter((w) => wy(w) > lo && wy(w) <= hi).sort((a, b) => wy(a) - wy(b) || a.bbox.x0 - b.bbox.x0);
    const text = (k: ColKey) => {
      const ws = mine.filter((w) => colOf(wx(w)) === k);
      // Keep reading order: line by line, left to right.
      return groupRows(ws).map((l) => splitCells(l).map((c) => c.text).join(" ")).join(" ").trim();
    };
    const confOf = (k: ColKey) => {
      const ws = mine.filter((w) => colOf(wx(w)) === k);
      const n = ws.reduce((s, w) => s + w.text.length, 0) || 1;
      return ws.reduce((s, w) => s + w.confidence * w.text.length, 0) / n;
    };
    const { name: course, code } = splitCourseCode(cleanCourse(text("course")));
    const a = text("attended");
    const d = text("delivered");
    const p = text("percent");
    if (TOTAL_RE.test(course) || (!course && !text("num") && rows.length > 0 && i === anchors.length - 1)) {
      skipped.push({ course: course || "Total", reason: "Totals row" });
      return;
    }
    if (isNA(a) || isNA(d)) {
      skipped.push({ course, reason: "N/A" });
      return;
    }
    rows.push(finishRow(course, code, parseCount(a), parseCount(d), p ? parsePercent(p) : null, confOf("course")));
  });
  return { rows, skipped };
}

function finishRow(course: string, code: string | null, attended: number | null, delivered: number | null, percent: number | null, courseConf: number): ErpRow {
  const check = checkCounts(attended, delivered, percent);
  if (!course) return { course, code, attended, delivered, percent, flag: "unrecognised", reason: "Course name not readable", suggestion: check.suggestion };
  if (check.flag === "ok" && courseConf < 60) return { course, code, attended, delivered, percent, flag: "low", reason: `Course name hard to read (${Math.round(courseConf)}% sure)`, suggestion: null };
  return { course, code, attended, delivered, percent, ...check };
}

/** No header found: take lines ending in "attended delivered percent" and the most name-like cell as the course. */
function readByShape(lines: OcrWord[][]): Omit<ErpParse, "headerFound" | "nearlyEmpty"> {
  const rows: ErpRow[] = [];
  const skipped: ErpParse["skipped"] = [];
  for (const ws of lines) {
    const cells = splitCells(ws);
    const tail = cells.slice(-3).map((c) => c.text);
    if (tail.length < 3) continue;
    const na = tail.filter(isNA).length;
    const [a, d, p] = [parseCount(tail[0]), parseCount(tail[1]), parsePercent(tail[2])];
    if (na < 2 && (a === null || d === null || p === null)) continue;
    const named = cells
      .slice(0, -3)
      .filter((c) => !/^(dr|prof|mr|mrs|ms)\b/i.test(c.text) && !/\d/.test(c.text))
      .sort((x, y) => y.text.replace(/[^A-Za-z]/g, "").length - x.text.replace(/[^A-Za-z]/g, "").length);
    const { name: course, code } = splitCourseCode(cleanCourse(named[0]?.text ?? ""));
    if (TOTAL_RE.test(course)) skipped.push({ course, reason: "Totals row" });
    else if (na >= 2) skipped.push({ course, reason: "N/A" });
    else {
      const r = finishRow(course, code, a, d, p, named[0]?.conf ?? 0);
      rows.push(r.flag === "ok" ? { ...r, flag: "low", reason: "Table header not found — check the course name" } : r);
    }
  }
  return { rows, skipped };
}

/* ───────────────────────── matching & saving ───────────────────────── */

export interface CourseMatch {
  /** Existing subject id, or null to add the course as a new subject. */
  subjectId: string | null;
  score: number;
  /** False when the guess needs the user's OK (weak, or a close runner-up). */
  sure: boolean;
}

/**
 * Matches each ERP course to an existing subject: "Structured Programming Concepts" → "SPC".
 * Sample subjects are never candidates (pass the timetable's `slots` so drifted ones are excluded too).
 */
export function matchCourses(rows: Pick<ErpRow, "course">[], subjects: SubjectRecord[], slots?: TimetableSlot[]): CourseMatch[] {
  subjects = subjects.filter((s) => !isNA(s.name) && !(slots ? isSampleLike(s, slots) : isSampleSubject(s)));
  const names = subjects.map((s) => s.name);
  return rows.map((r) => {
    if (!r.course.trim() || isNA(r.course) || !subjects.length) return { subjectId: null, score: 0, sure: true };
    const exact = subjects.find((s) => subjectKey(s.name) === subjectKey(r.course));
    if (exact) return { subjectId: exact.id, score: 1, sure: true };
    const best = bestMatch(r.course, names);
    if (!best) {
      // OCR often garbles a course number ("Mathematics-III" read as "-II"): compare the names without it, but ask.
      const stem = (t: string) => t.replace(/[\s-]+([ivx]{1,4}|\d{1,2})$/i, "");
      const loose = bestMatch(stem(r.course), names.map(stem));
      if (loose && loose.score >= 0.85) {
        const s = subjects.find((x) => stem(x.name) === loose.name)!;
        return { subjectId: s.id, score: loose.score * 0.6, sure: false };
      }
      return { subjectId: null, score: 0, sure: true };
    }
    const runnerUp = Math.max(0, ...names.filter((n) => n !== best.name).map((n) => nameSimilarity(r.course, n)));
    const id = subjects.find((s) => s.name === best.name)!.id;
    return { subjectId: id, score: best.score, sure: best.score >= 0.85 && runnerUp < best.score - 0.1 };
  });
}

export interface ErpDecision {
  course: string;
  /** Course code from the ERP, stored on the subject as a label. */
  code?: string | null;
  attended: number;
  delivered: number;
  /** Existing subject to update, or null for a new subject named after the course. */
  subjectId: string | null;
}

/** Subjects that two or more rows are assigned to (the user must pick one row each). */
export function duplicateTargets(decisions: ErpDecision[]): Set<string> {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const d of decisions) if (d.subjectId) (seen.has(d.subjectId) ? dup : seen).add(d.subjectId);
  return dup;
}

/**
 * Applies reviewed ERP counts: matched subjects get the ERP's attended and
 * delivered (the ERP holds the running totals); new courses are added.
 * Subjects the ERP didn't mention are left as they are, names unchanged.
 */
export function applyErp(subjects: SubjectRecord[], decisions: ErpDecision[]): SubjectRecord[] {
  const out = subjects.map((s) => ({ ...s }));
  for (const d of decisions) {
    if (d.delivered <= 0 || (!d.subjectId && (isNA(d.course) || !d.course.trim()))) continue;
    const attended = Math.max(0, Math.min(d.attended, d.delivered));
    const target = d.subjectId ? out.find((s) => s.id === d.subjectId) : out.find((s) => subjectKey(s.name) === subjectKey(d.course));
    if (target) {
      target.attended = attended;
      target.total = d.delivered;
      target.own = true;
      delete target.sample;
      if (d.code) target.code = d.code;
    } else if (d.course.trim()) out.push({ id: uid(), name: d.course.trim(), attended, total: d.delivered, own: true, ...(d.code ? { code: d.code } : {}) });
  }
  return out;
}

/**
 * Saves an ERP import. Real attendance replaces the sample semester: if any
 * sample subjects or classes are present they are removed first (decisions
 * only ever point at the user's own subjects).
 */
export function importErp(
  subjects: SubjectRecord[],
  slots: TimetableSlot[],
  decisions: ErpDecision[],
): { subjects: SubjectRecord[]; slots: TimetableSlot[]; sampleCleared: boolean } {
  const c = clearSample(subjects, slots);
  return { subjects: applyErp(c.subjects, decisions), slots: c.slots, sampleCleared: c.cleared };
}
