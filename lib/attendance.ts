import { DAYS, type AppSettings, type AppState, type DayName, type SimChoice, type SubjectRecord, type TimetableSlot } from "./types";

/* ───────────────────────── ids ───────────────────────── */

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/* ───────────────────────── core formulas ─────────────────────────
 * A = attended, T = total conducted, P = target as a decimal.
 * Lectures needed:  x = max(0, ceil((P·T − A) / (1 − P)))
 * Safe skips:       y = max(0, floor((A − P·T) / P))
 * A tiny epsilon keeps floating point noise (e.g. 0.75·40 = 30.000000004)
 * from turning an exact hit into an extra lecture.
 */
const EPS = 1e-9;

export function clampTarget(t: number): number {
  if (!Number.isFinite(t)) return 75;
  return Math.min(99, Math.max(1, Math.round(t)));
}

export function percent(attended: number, total: number): number {
  return total <= 0 ? 100 : (attended / total) * 100;
}

export function lecturesNeeded(attended: number, total: number, targetPct: number): number {
  const P = clampTarget(targetPct) / 100;
  return Math.max(0, Math.ceil((P * total - attended) / (1 - P) - EPS));
}

export function safeSkips(attended: number, total: number, targetPct: number): number {
  const P = clampTarget(targetPct) / 100;
  return Math.max(0, Math.floor((attended - P * total) / P + EPS));
}

export type Health = "safe" | "ontrack" | "below";

/** Emerald when comfortably above (≥ target + 5), aqua when just above, coral below. */
export function health(attended: number, total: number, targetPct: number): Health {
  const p = percent(attended, total);
  if (p + EPS < targetPct) return "below";
  if (p >= targetPct + 5) return "safe";
  return "ontrack";
}

/**
 * One Present (+1 attended, +1 total) or Absent (+1 total) tap on a subject. With undo, takes that
 * same tap back, never pushing counts below zero; a subject that has since been deleted is left alone.
 */
export function applyMark(list: SubjectRecord[], id: string, present: boolean, undo = false): SubjectRecord[] {
  const d = undo ? -1 : 1;
  return list.map((x) =>
    x.id !== id
      ? x
      : {
          ...x,
          total: Math.max(0, x.total + d),
          attended: Math.min(Math.max(0, x.total + d), Math.max(0, x.attended + (present ? d : 0))),
        },
  );
}

export function fmtPct(p: number, digits = 1): string {
  return `${p.toFixed(digits).replace(/\.0+$/, "")}%`;
}

/* ───────────────────────── subjects ───────────────────────── */

/**
 * Splits an ERP course code off the front of a subject name:
 * "26CSE0105-Structured Programming Concepts" → { code: "26CSE0105", name: "Structured Programming Concepts" }.
 * A code mixes letters and digits ("CS301", "CSE-201", "21MAT101"), so names like
 * "EM-III" or "C++ Programming" are left alone.
 */
export function splitCourseCode(full: string): { code: string | null; name: string } {
  const m = /^\s*([A-Za-z0-9]+(?:[-/.]\d[A-Za-z0-9]*)?)\s*(?:[-–—:|]\s*|\s+)(.+)$/.exec(full);
  if (m) {
    const code = m[1];
    const rest = m[2].trim();
    const digits = code.replace(/\D/g, "").length;
    const lettersInCode = code.replace(/[^A-Za-z]/g, "").length;
    if (digits >= 2 && lettersInCode >= 2 && code.length <= 15 && rest.replace(/[^A-Za-z]/g, "").length >= 3) return { code: code.toUpperCase(), name: rest };
  }
  return { code: null, name: full.trim() };
}

export function subjectKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface SubjectStats {
  name: string;
  attended: number;
  total: number;
  pct: number;
  needed: number;
  skips: number;
  health: Health;
  weeklyLectures: number;
}

export function weeklyLoad(slots: TimetableSlot[], settings: AppSettings): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of slots) {
    if (s.day === "Sun" || (s.day === "Sat" && !settings.saturdayIsWorking)) continue;
    const k = subjectKey(s.subject);
    m.set(k, (m.get(k) ?? 0) + s.lectureWeight);
  }
  return m;
}

export function subjectStats(state: AppState): SubjectStats[] {
  const t = state.settings.target;
  const load = weeklyLoad(state.slots, state.settings);
  return state.subjects.map((s) => ({
    name: s.name,
    attended: s.attended,
    total: s.total,
    pct: percent(s.attended, s.total),
    needed: lecturesNeeded(s.attended, s.total, t),
    skips: safeSkips(s.attended, s.total, t),
    health: health(s.attended, s.total, t),
    weeklyLectures: load.get(subjectKey(s.name)) ?? 0,
  }));
}

export function overallStats(state: AppState) {
  const A = state.subjects.reduce((n, s) => n + s.attended, 0);
  const T = state.subjects.reduce((n, s) => n + s.total, 0);
  const t = state.settings.target;
  return {
    attended: A,
    total: T,
    pct: percent(A, T),
    needed: lecturesNeeded(A, T, t),
    skips: safeSkips(A, T, t),
    health: health(A, T, t),
  };
}

/* ───────────────────────── calendar ───────────────────────── */

export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function fromISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  r.setDate(r.getDate() + n);
  return r;
}

export function startOfToday(): Date {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

/** Whole calendar days from `a` to `b` (DST-safe). */
export function daysBetween(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86_400_000);
}

export function dayNameOf(d: Date): DayName {
  return DAYS[(d.getDay() + 6) % 7];
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }): string {
  return fromISO(iso).toLocaleDateString(undefined, opts);
}

export function isClassDay(d: Date, settings: AppSettings, holidaySet?: Set<string>): boolean {
  const name = dayNameOf(d);
  if (name === "Sun") return false;
  if (name === "Sat" && !settings.saturdayIsWorking) return false;
  const hs = holidaySet ?? new Set(settings.holidays);
  return !hs.has(toISO(d));
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function sortSlots(slots: TimetableSlot[]): TimetableSlot[] {
  return [...slots].sort(
    (a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || timeToMinutes(a.startTime) - timeToMinutes(b.startTime),
  );
}

export interface UpcomingLecture {
  key: string; // `${date}|${slotId}`
  date: string;
  day: DayName;
  slot: TimetableSlot;
}

/** Lectures on the next `classDays` class days (with at least one class), starting `from`. */
export function upcomingLectures(state: AppState, from: Date, classDays: number): UpcomingLecture[] {
  const out: UpcomingLecture[] = [];
  const hs = new Set(state.settings.holidays);
  const byDay = groupSlotsByDay(state.slots);
  let found = 0;
  for (let i = 0; i < 400 && found < classDays; i++) {
    const d = addDays(from, i);
    if (!isClassDay(d, state.settings, hs)) continue;
    const day = dayNameOf(d);
    const slots = byDay.get(day) ?? [];
    if (slots.length === 0) continue;
    found++;
    const iso = toISO(d);
    for (const slot of slots) out.push({ key: `${iso}|${slot.id}`, date: iso, day, slot });
  }
  return out;
}

function groupSlotsByDay(slots: TimetableSlot[]): Map<DayName, TimetableSlot[]> {
  const m = new Map<DayName, TimetableSlot[]>();
  for (const s of sortSlots(slots)) {
    const list = m.get(s.day) ?? [];
    list.push(s);
    m.set(s.day, list);
  }
  return m;
}

/* ───────────────────────── working tally ───────────────────────── */

type Tally = Map<string, { name: string; A: number; T: number }>;

function makeTally(state: AppState): Tally {
  const m: Tally = new Map();
  for (const s of state.subjects) {
    const k = subjectKey(s.name);
    const prev = m.get(k);
    if (prev) {
      prev.A += s.attended;
      prev.T += s.total;
    } else m.set(k, { name: s.name, A: s.attended, T: s.total });
  }
  // Timetable subjects with no ERP record start at 0/0.
  for (const sl of state.slots) {
    const k = subjectKey(sl.subject);
    if (!m.has(k)) m.set(k, { name: sl.subject, A: 0, T: 0 });
  }
  return m;
}

function tallyTotals(t: Tally) {
  let A = 0;
  let T = 0;
  for (const v of t.values()) {
    A += v.A;
    T += v.T;
  }
  return { A, T };
}

/* ───────────────────────── recovery planner ───────────────────────── */

export type PlanMode = "subjects" | "overall";

export interface PlanClass {
  slot: TimetableSlot;
  subject: string;
  weight: number;
  /** Skipping this one would leave (or push) the goal below target. */
  required: boolean;
  pctAfter: number;
}

export interface PlanDay {
  date: string;
  day: DayName;
  dayIndex: number; // calendar days from today
  classes: PlanClass[];
  overallAfter: number;
  crossed: string[]; // subjects that cross the target on this day
  overallCrossed: boolean;
}

export interface SubjectRecovery {
  name: string;
  pct: number;
  needed: number;
  recoveryDate: string | null;
  calendarDays: number | null;
  classDays: number | null;
  unreachable: boolean; // below target but never scheduled
}

export interface RecoveryPlan {
  mode: PlanMode;
  alreadyMet: boolean;
  days: PlanDay[];
  recoveryDate: string | null;
  calendarDays: number | null;
  classDays: number;
  lecturesAttended: number;
  overall: { pct: number; needed: number; recoveryDate: string | null; calendarDays: number | null };
  subjects: SubjectRecovery[];
  horizonHit: boolean;
}

const HORIZON_DAYS = 366;

export function buildRecoveryPlan(state: AppState, mode: PlanMode, today: Date = startOfToday()): RecoveryPlan {
  const target = state.settings.target;
  const P = target / 100;
  const tally = makeTally(state);
  const hs = new Set(state.settings.holidays);
  const byDay = groupSlotsByDay(state.slots);
  const scheduled = new Set(state.slots.map((s) => subjectKey(s.subject)));

  const below = (A: number, T: number) => T > 0 && A + EPS < P * T;
  const canSkip = (A: number, T: number, w: number) => safeSkips(A, T, target) >= w;

  const start = tallyTotals(tally);
  const initial = new Map([...tally].map(([k, v]) => [k, { ...v }]));

  // Subjects the plan has to lift (only those we can actually attend).
  const pendingSubjects = new Set([...tally].filter(([k, v]) => below(v.A, v.T) && scheduled.has(k)).map(([k]) => k));
  const subjectCross = new Map<string, { date: string; dayIndex: number; classDays: number }>();
  let overallCross: { date: string; dayIndex: number } | null = below(start.A, start.T) ? null : { date: "", dayIndex: 0 };

  const goalMet = () => (mode === "overall" ? overallCross !== null : pendingSubjects.size === 0);
  const alreadyMet = goalMet();

  const days: PlanDay[] = [];
  let classDays = 0;
  let lectures = 0;
  let goalDayCount: number | null = alreadyMet ? 0 : null;

  // Walk until every reachable subject AND the overall have crossed, so per-subject dates are known
  // regardless of the plan mode; the visible checklist is cut at the mode's goal.
  const everythingDone = () => pendingSubjects.size === 0 && overallCross !== null;

  if (state.slots.length > 0) {
    for (let i = 1; i <= HORIZON_DAYS && !everythingDone(); i++) {
      const d = addDays(today, i);
      if (!isClassDay(d, state.settings, hs)) continue;
      const dn = dayNameOf(d);
      const slots = byDay.get(dn) ?? [];
      if (slots.length === 0) continue;
      const iso = toISO(d);
      classDays++;
      const classes: PlanClass[] = [];
      const crossed: string[] = [];
      let overallCrossedToday = false;
      for (const slot of slots) {
        const k = subjectKey(slot.subject);
        const rec = tally.get(k)!;
        const w = slot.lectureWeight;
        const tot = tallyTotals(tally);
        const required =
          mode === "overall"
            ? overallCross === null || !canSkip(tot.A, tot.T, w)
            : below(rec.A, rec.T) || !canSkip(rec.A, rec.T, w);
        rec.A += w;
        rec.T += w;
        if (goalDayCount === null) lectures += w;
        classes.push({ slot, subject: rec.name, weight: w, required, pctAfter: percent(rec.A, rec.T) });
        if (pendingSubjects.has(k) && !below(rec.A, rec.T)) {
          pendingSubjects.delete(k);
          subjectCross.set(k, { date: iso, dayIndex: i, classDays });
          crossed.push(rec.name);
        }
        const after = tallyTotals(tally);
        if (overallCross === null && !below(after.A, after.T)) {
          overallCross = { date: iso, dayIndex: i };
          overallCrossedToday = true;
        }
      }
      if (goalDayCount === null) {
        const after = tallyTotals(tally);
        days.push({
          date: iso,
          day: dn,
          dayIndex: i,
          classes,
          overallAfter: percent(after.A, after.T),
          crossed,
          overallCrossed: overallCrossedToday,
        });
        if (goalMet()) goalDayCount = classDays;
      }
    }
  }

  const last = goalDayCount !== null && days.length ? days[days.length - 1] : null;
  const recoveryDate = alreadyMet ? null : last?.date ?? null;

  const subjects: SubjectRecovery[] = [...initial].map(([k, v]) => {
    const cross = subjectCross.get(k);
    const isBelow = below(v.A, v.T);
    return {
      name: v.name,
      pct: percent(v.A, v.T),
      needed: lecturesNeeded(v.A, v.T, target),
      recoveryDate: cross?.date ?? null,
      calendarDays: isBelow ? cross?.dayIndex ?? null : 0,
      classDays: isBelow ? cross?.classDays ?? null : 0,
      unreachable: isBelow && !scheduled.has(k),
    };
  });

  const oc = overallCross as { date: string; dayIndex: number } | null;
  return {
    mode,
    alreadyMet,
    days: alreadyMet ? [] : days,
    recoveryDate,
    calendarDays: alreadyMet ? 0 : last?.dayIndex ?? null,
    classDays: alreadyMet ? 0 : goalDayCount ?? classDays,
    lecturesAttended: alreadyMet ? 0 : lectures,
    overall: {
      pct: percent(start.A, start.T),
      needed: lecturesNeeded(start.A, start.T, target),
      recoveryDate: oc && oc.date ? oc.date : null,
      calendarDays: oc ? oc.dayIndex : null,
    },
    subjects,
    horizonHit: !alreadyMet && goalDayCount === null,
  };
}

/* ───────────────────────── skip advisor ───────────────────────── */

export interface BunkDay {
  date: string;
  day: DayName;
  lectures: number;
  ok: boolean;
  overallOk: boolean;
  subjects: { name: string; load: number; buffer: number; ok: boolean }[];
  limiting: string | null;
}

/** For each of the next class days: could you skip the whole day using today's buffers? */
export function safeBunkDays(state: AppState, from: Date, classDays = 10): BunkDay[] {
  const target = state.settings.target;
  const tally = makeTally(state);
  const tot = tallyTotals(tally);
  const overallBuffer = safeSkips(tot.A, tot.T, target);
  const lecs = upcomingLectures(state, from, classDays);
  const byDate = new Map<string, UpcomingLecture[]>();
  for (const l of lecs) byDate.set(l.date, [...(byDate.get(l.date) ?? []), l]);

  return [...byDate].map(([date, list]) => {
    const load = new Map<string, number>();
    for (const l of list) {
      const k = subjectKey(l.slot.subject);
      load.set(k, (load.get(k) ?? 0) + l.slot.lectureWeight);
    }
    const subjects = [...load].map(([k, n]) => {
      const r = tally.get(k)!;
      const buffer = safeSkips(r.A, r.T, target);
      return { name: r.name, load: n, buffer, ok: buffer >= n };
    });
    const lectures = [...load.values()].reduce((a, b) => a + b, 0);
    const overallOk = overallBuffer >= lectures;
    const worst = subjects.filter((s) => !s.ok).sort((a, b) => a.buffer - a.load - (b.buffer - b.load))[0];
    return {
      date,
      day: list[0].day,
      lectures,
      ok: subjects.every((s) => s.ok) && overallOk,
      overallOk,
      subjects,
      limiting: worst?.name ?? (overallOk ? null : "Overall"),
    };
  });
}

export interface RankedSkip {
  lecture: UpcomingLecture;
  subject: string;
  buffer: number;
  margin: number; // buffer left after skipping this one
  pctIfSkipped: number;
  safe: boolean;
}

export function rankLectureSkips(state: AppState, from: Date, classDays = 5): RankedSkip[] {
  const target = state.settings.target;
  const tally = makeTally(state);
  return upcomingLectures(state, from, classDays)
    .map((l) => {
      const r = tally.get(subjectKey(l.slot.subject))!;
      const buffer = safeSkips(r.A, r.T, target);
      const w = l.slot.lectureWeight;
      return {
        lecture: l,
        subject: r.name,
        buffer,
        margin: buffer - w,
        pctIfSkipped: percent(r.A, r.T + w),
        safe: buffer >= w,
      };
    })
    .sort((a, b) => b.margin - a.margin || b.buffer - a.buffer || a.lecture.date.localeCompare(b.lecture.date));
}

/* ───────────────────────── what-if simulator ───────────────────────── */

export interface Projection {
  subjects: { name: string; before: number; after: number; attended: number; total: number; health: Health }[];
  overall: { before: number; after: number; attended: number; total: number; health: Health };
}

export function simulate(state: AppState, lectures: UpcomingLecture[], choices: Record<string, SimChoice>): Projection {
  const target = state.settings.target;
  const tally = makeTally(state);
  const before = new Map([...tally].map(([k, v]) => [k, percent(v.A, v.T)]));
  const t0 = tallyTotals(tally);
  for (const l of lectures) {
    const c = choices[l.key] ?? "attend";
    if (c === "cancelled") continue;
    const r = tally.get(subjectKey(l.slot.subject))!;
    const w = l.slot.lectureWeight;
    r.T += w;
    if (c === "attend") r.A += w;
  }
  const t1 = tallyTotals(tally);
  return {
    subjects: [...tally].map(([k, v]) => ({
      name: v.name,
      before: before.get(k) ?? 100,
      after: percent(v.A, v.T),
      attended: v.A,
      total: v.T,
      health: health(v.A, v.T, target),
    })),
    overall: {
      before: percent(t0.A, t0.T),
      after: percent(t1.A, t1.T),
      attended: t1.A,
      total: t1.T,
      health: health(t1.A, t1.T, target),
    },
  };
}

/* ───────────────────────── fuzzy subject matching ───────────────────────── */

const STOP = new Set(["of", "and", "the", "to", "in", "for", "a", "an", "&", "with"]);
const LAB_RE = /\b(lab|labs|laboratory|practical|practicals|prac|workshop)\b/;

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function dice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) ?? 0);
  return (2 * inter) / (a.length - 1 + (b.length - 1));
}

/** "dbms" ⇄ "database management systems", "os" ⇄ "operating systems". */
function isAbbreviation(short: string, longWords: string[]): boolean {
  const words = longWords.filter((w) => !STOP.has(w));
  if (short.length < 2 || words.length < 2 || short.length > 8) return false;
  const compact = words.join("");
  if (short[0] !== compact[0]) return false;
  // must be a subsequence of the long name...
  let j = 0;
  for (const ch of compact) if (ch === short[j]) j++;
  if (j < short.length) return false;
  // ...and contain every word initial, in order
  let k = 0;
  for (const w of words) {
    const at = short.indexOf(w[0], k);
    if (at < 0) return false;
    k = at + 1;
  }
  return true;
}

const NUMERAL_RE = /^(?:[ivx]{1,4}|\d{1,2})$/;

/** "eng comm" ⇄ "english communication", "engg maths" ⇄ "engineering mathematics": each word shortened in place. */
function isWordwiseShortening(shortWords: string[], longWords: string[]): boolean {
  const sw = shortWords.filter((w) => !STOP.has(w));
  const lw = longWords.filter((w) => !STOP.has(w));
  if (sw.length < 2 || sw.length !== lw.length || sw.join("") === lw.join("")) return false;
  return sw.every((w, i) => {
    const l = lw[i];
    if (w[0] !== l[0] || w.length > l.length) return false;
    let j = 0;
    for (const ch of l) if (ch === w[j]) j++;
    return j === w.length;
  });
}

export function nameSimilarity(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  // Numbered courses: "EM-III" ⇄ "Engineering Mathematics III" compare by their stems; "Maths II" ≠ "Maths III".
  const ta = na.split(" ");
  const tb = nb.split(" ");
  const la = ta[ta.length - 1];
  const lb = tb[tb.length - 1];
  if (ta.length > 1 && tb.length > 1 && NUMERAL_RE.test(la) && NUMERAL_RE.test(lb)) {
    const stem = nameSimilarity(ta.slice(0, -1).join(" "), tb.slice(0, -1).join(" "));
    return la === lb ? stem * 0.98 : stem * 0.5;
  }
  const labPenalty = LAB_RE.test(na) !== LAB_RE.test(nb) ? 0.6 : 1;
  const ca = na.replace(LAB_RE, " ").trim();
  const cb = nb.replace(LAB_RE, " ").trim();
  const wa = ca.split(" ").filter(Boolean);
  const wb = cb.split(" ").filter(Boolean);
  const ja = wa.join("");
  const jb = wb.join("");
  let score = 0;
  if (ja === jb) score = 0.97;
  else if ((wa.length === 1 && isAbbreviation(ja, wb)) || (wb.length === 1 && isAbbreviation(jb, wa))) score = 0.9;
  else if (isWordwiseShortening(ja.length <= jb.length ? wa : wb, ja.length <= jb.length ? wb : wa)) score = 0.88;
  else {
    const sa = new Set(wa.filter((w) => !STOP.has(w)));
    const sb = new Set(wb.filter((w) => !STOP.has(w)));
    const inter = [...sa].filter((w) => sb.has(w)).length;
    const jacc = inter / Math.max(1, new Set([...sa, ...sb]).size);
    const contains = ja.includes(jb) || jb.includes(ja) ? 0.75 : 0;
    score = Math.max(dice(ja, jb), jacc, contains);
  }
  return score * labPenalty;
}

export function bestMatch(name: string, candidates: string[], threshold = 0.55): { name: string; score: number } | null {
  let best: { name: string; score: number } | null = null;
  for (const c of candidates) {
    const s = nameSimilarity(name, c);
    if (!best || s > best.score) best = { name: c, score: s };
  }
  return best && best.score >= threshold ? best : null;
}

/* ───────────────────────── misc helpers ───────────────────────── */

export function mergeSubjects(subjects: SubjectRecord[], fromId: string, intoId: string): SubjectRecord[] {
  const from = subjects.find((s) => s.id === fromId);
  if (!from || fromId === intoId) return subjects;
  return subjects
    .filter((s) => s.id !== fromId)
    .map((s) => (s.id === intoId ? { ...s, attended: s.attended + from.attended, total: s.total + from.total } : s));
}
