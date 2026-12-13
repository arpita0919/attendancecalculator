/**
 * Rules for replacing data: telling the sample semester apart from the
 * user's own data, clearing it when real data arrives, and finding subjects
 * a new timetable dropped. Pure: no React, no storage.
 */
import { splitCourseCode, subjectKey, uid } from "./attendance";
import { SAMPLE_SLOTS, SAMPLE_SUBJECTS } from "./sample";
import type { AppState, SubjectRecord, TimetableSlot } from "./types";

/** "N/A", "NA", "n.a.", "-", "nil" and OCR variants such as "N/4". */
export function isNA(s: string): boolean {
  const t = s.replace(/\s+/g, "").toLowerCase();
  return /^(n\/?a|n\.a\.?|na|nil|-+|—|–)$/.test(t) || /^n[/\\|1l]?[a4]$/.test(t);
}

const sameSubject = (a: Pick<SubjectRecord, "name" | "attended" | "total">, b: Pick<SubjectRecord, "name" | "attended" | "total">) =>
  a.name === b.name && a.attended === b.attended && a.total === b.total;

const sameSlot = (a: Omit<TimetableSlot, "id" | "sample">, b: Omit<TimetableSlot, "id" | "sample">) =>
  a.day === b.day && a.subject === b.subject && a.startTime === b.startTime && a.endTime === b.endTime && a.lectureWeight === b.lectureWeight;

/**
 * A sample subject: flagged, or (data saved before the flag existed) its name
 * and both counts exactly match the sample semester.
 */
export function isSampleSubject(s: SubjectRecord): boolean {
  return s.sample === true || SAMPLE_SUBJECTS.some((x) => sameSubject(x, s));
}

export function isSampleSlot(s: TimetableSlot): boolean {
  return s.sample === true || SAMPLE_SLOTS.some((x) => sameSlot(x, s));
}

const SAMPLE_NAMES = new Set(SAMPLE_SUBJECTS.map((s) => subjectKey(s.name)));

/** Named like a sample subject (any counts). */
export const hasSampleName = (s: Pick<SubjectRecord, "name">) => SAMPLE_NAMES.has(subjectKey(s.name));

/**
 * A sample subject whose counts drifted (e.g. Present/Absent taps on sample
 * data saved before the flag existed): a sample name, no class in the user's
 * own timetable, and never confirmed as the user's own (`own`).
 */
function isDriftedSample(s: SubjectRecord, slots: TimetableSlot[]): boolean {
  if (s.own || !hasSampleName(s)) return false;
  const key = subjectKey(s.name);
  return !slots.some((sl) => !isSampleSlot(sl) && subjectKey(sl.subject) === key);
}

/** Sample, strictly or by drift: what clearing the sample removes. */
export function isSampleLike(s: SubjectRecord, slots: TimetableSlot[]): boolean {
  return isSampleSubject(s) || isDriftedSample(s, slots);
}

/** The user's own subjects (never the sample's, drifted ones included). */
export function ownSubjects(state: Pick<AppState, "subjects" | "slots">): SubjectRecord[] {
  return state.subjects.filter((s) => !isSampleLike(s, state.slots));
}

/** Real data is present: a class of the user's own, or a subject that isn't the sample's. */
export function hasRealData(state: Pick<AppState, "subjects" | "slots">): boolean {
  return state.slots.some((s) => !isSampleSlot(s)) || state.subjects.some((s) => !isSampleSubject(s) && (s.own || !hasSampleName(s)));
}

/** Classes the user added themselves (sample classes don't count): what a scan would replace. */
export function ownClassCount(slots: TimetableSlot[]): number {
  return slots.filter((s) => !isSampleSlot(s)).length;
}

export function hasSample(state: Pick<AppState, "subjects" | "slots">): boolean {
  return state.subjects.some((s) => isSampleLike(s, state.slots)) || state.slots.some(isSampleSlot);
}

/** Every class's subject gets a subject record (new ones start at 0/0). */
export function ensureSubjectsForSlots(subjects: SubjectRecord[], slots: TimetableSlot[]): SubjectRecord[] {
  const out = [...subjects];
  for (const sl of slots) {
    const name = sl.subject.trim();
    if (name && !out.some((s) => subjectKey(s.name) === subjectKey(name))) out.push({ id: uid(), name, attended: 0, total: 0 });
  }
  return out;
}

/**
 * Removes every sample subject (drifted ones included) and sample class; real
 * classes keep a subject (at 0/0 if theirs was sample).
 */
export function clearSample(subjects: SubjectRecord[], slots: TimetableSlot[]): { subjects: SubjectRecord[]; slots: TimetableSlot[]; cleared: boolean } {
  const keptSubjects = subjects.filter((s) => !isSampleLike(s, slots));
  const keptSlots = slots.filter((s) => !isSampleSlot(s));
  const cleared = keptSubjects.length !== subjects.length || keptSlots.length !== slots.length;
  return { subjects: ensureSubjectsForSlots(keptSubjects, keptSlots), slots: keptSlots, cleared };
}

/** An "N/A" subject with no classes: a leftover from an ERP table's N/A row. */
const isStrayNA = (s: SubjectRecord, slots: TimetableSlot[]) => isNA(s.name) && !slots.some((sl) => subjectKey(sl.subject) === subjectKey(s.name));

/**
 * Tidies state read from storage or a backup:
 * - flags sample subjects/classes saved before the flag existed;
 * - drops "N/A" subjects that have no classes;
 * - if real data (a class or subject of the user's own) is saved next to
 *   sample data, clears the sample, drifted sample subjects included.
 */
/**
 * Moves ERP course codes out of subject names saved before codes were split off:
 * "26CSE0105-Structured Programming Concepts" → name "Structured Programming Concepts",
 * code "26CSE0105". Timetable classes using the old name follow it. A name is left as
 * it is if another subject already has the clean name (no silent merges).
 */
export function splitStoredCodes(subjects: SubjectRecord[], slots: TimetableSlot[]): { subjects: SubjectRecord[]; slots: TimetableSlot[] } {
  const renamed = new Map<string, string>();
  const taken = new Set(subjects.map((s) => subjectKey(s.name)));
  const out = subjects.map((s) => {
    const { code, name } = splitCourseCode(s.name);
    if (!code || taken.has(subjectKey(name))) return s;
    taken.add(subjectKey(name));
    renamed.set(subjectKey(s.name), name);
    return { ...s, name, code: s.code ?? code };
  });
  if (!renamed.size) return { subjects, slots };
  return { subjects: out, slots: slots.map((t) => (renamed.has(subjectKey(t.subject)) ? { ...t, subject: renamed.get(subjectKey(t.subject))! } : t)) };
}

export function normalizeState(state: AppState): { state: AppState; notice: string | null } {
  const flagS = (s: SubjectRecord): SubjectRecord => (isSampleSubject(s) ? { ...s, sample: true } : s);
  const flagT = (s: TimetableSlot): TimetableSlot => (isSampleSlot(s) ? { ...s, sample: true } : s);
  const split = splitStoredCodes(state.subjects, state.slots);
  let slots = split.slots.map(flagT);
  let subjects = split.subjects.map(flagS).filter((s) => !isStrayNA(s, slots));
  let notice: string | null = null;
  if (hasRealData({ subjects, slots }) && hasSample({ subjects, slots })) {
    ({ subjects, slots } = clearSample(subjects, slots));
    notice = "Sample data cleared — you’re seeing only your own timetable and attendance now.";
  }
  return { state: { ...state, subjects, slots }, notice };
}

function withFlag<T extends { sample?: boolean }>(x: T, sample: boolean): T {
  const out = { ...x };
  if (sample) out.sample = true;
  else delete out.sample;
  return out;
}

export interface SavePlan {
  subjects: SubjectRecord[];
  slots: TimetableSlot[];
  /** Sample subjects/classes were removed because a real timetable arrived. */
  sampleCleared: boolean;
  /** The user's own subjects that had classes before but none in the new timetable. */
  orphans: SubjectRecord[];
}

/**
 * Plans a timetable save (scan or manual editor).
 * `nextSubjects` is the editor's subject list, or null to keep the current
 * subjects (a scan): counts are kept and new subjects added at 0/0.
 * Subjects and classes the editor left unchanged keep their sample flag.
 * Any real class in the new timetable clears the sample semester.
 */
export function planTimetableSave(
  prev: Pick<AppState, "subjects" | "slots">,
  nextSubjects: SubjectRecord[] | null,
  nextSlots: TimetableSlot[],
): SavePlan {
  const prevSubjects = new Map(prev.subjects.map((s) => [s.id, s]));
  const prevSlots = new Map(prev.slots.map((s) => [s.id, s]));
  let subjects = (nextSubjects ?? prev.subjects).map((s) => {
    const before = prevSubjects.get(s.id);
    const sample = !!before && isSampleSubject(before) && sameSubject(before, s);
    return withFlag(s, sample);
  });
  let slots = nextSlots.map((s) => {
    const before = prevSlots.get(s.id);
    const sample = !!before && isSampleSlot(before) && sameSlot(before, s);
    return withFlag(s, sample);
  });

  let sampleCleared = false;
  if (slots.some((s) => !s.sample)) {
    const c = clearSample(subjects, slots);
    ({ subjects, slots } = c);
    sampleCleared = c.cleared;
  }
  subjects = ensureSubjectsForSlots(subjects, slots);

  const has = (list: TimetableSlot[], name: string) => list.some((sl) => subjectKey(sl.subject) === subjectKey(name));
  const orphans = subjects.filter((s) => !s.sample && has(prev.slots, s.name) && !has(slots, s.name));
  return { subjects, slots, sampleCleared, orphans };
}

/** The plan's subjects without its orphans (the user chose "Remove"). */
export function withoutOrphans(plan: SavePlan): SubjectRecord[] {
  const gone = new Set(plan.orphans.map((s) => s.id));
  return plan.subjects.filter((s) => !gone.has(s.id));
}
