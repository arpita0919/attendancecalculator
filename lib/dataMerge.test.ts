import { describe, expect, it } from "vitest";
import {
  clearSample,
  hasRealData,
  hasSample,
  hasSampleName,
  isSampleLike,
  isSampleSlot,
  isSampleSubject,
  normalizeState,
  ownClassCount,
  ownSubjects,
  planTimetableSave,
  splitStoredCodes,
  withoutOrphans,
} from "./dataMerge";
import { importErp, matchCourses } from "./erpOcr";
import { emptyState, sampleState } from "./sample";
import { parseStateWithNotice } from "./store";
import type { AppState, SubjectRecord, TimetableSlot } from "./types";

const sub = (name: string, attended = 0, total = 0, extra: Partial<SubjectRecord> = {}): SubjectRecord => ({ id: `id-${name}`, name, attended, total, ...extra });
const slot = (subject: string, day: TimetableSlot["day"] = "Mon", startTime = "09:00", endTime = "10:00", extra: Partial<TimetableSlot> = {}): TimetableSlot => ({
  id: `slot-${subject}-${day}-${startTime}`,
  day,
  subject,
  startTime,
  endTime,
  lectureWeight: 1,
  ...extra,
});
const names = (l: { name: string }[]) => l.map((s) => s.name);
/** The sample semester as it was saved before the flag existed. */
const legacySample = (): AppState => {
  const s = sampleState();
  return {
    ...s,
    subjects: s.subjects.map(({ sample, ...x }) => (void sample, x)),
    slots: s.slots.map(({ sample, ...x }) => (void sample, x)),
  };
};

describe("telling sample data apart", () => {
  it("flags every sample subject and class", () => {
    const s = sampleState();
    expect(s.subjects.every((x) => x.sample)).toBe(true);
    expect(s.slots.every((x) => x.sample)).toBe(true);
    expect(hasSample(s)).toBe(true);
  });

  it("recognises unflagged sample subjects only by exact name and counts", () => {
    expect(isSampleSubject(sub("Data Structures", 36, 46))).toBe(true);
    expect(isSampleSubject(sub("Data Structures", 30, 46))).toBe(false);
    expect(isSampleSubject(sub("data structures", 36, 46))).toBe(false);
    expect(isSampleSubject(sub("Data Structures", 0, 0, { sample: true }))).toBe(true);
    expect(isSampleSlot(slot("Data Structures"))).toBe(true);
    expect(isSampleSlot(slot("Data Structures", "Mon", "10:00", "11:00"))).toBe(false);
    expect(hasSample({ subjects: [sub("SPC", 32, 40)], slots: [slot("SPC")] })).toBe(false);
  });

  it("clearSample keeps the user's own data and gives their classes a subject", () => {
    const s = sampleState();
    const c = clearSample([...s.subjects, sub("SPC", 32, 40)], [...s.slots, slot("SPC", "Sat"), slot("Data Structures", "Sat")]);
    expect(c.cleared).toBe(true);
    expect(c.subjects.map((x) => [x.name, x.attended, x.total])).toEqual([
      ["SPC", 32, 40],
      ["Data Structures", 0, 0],
    ]);
    expect(c.slots).toHaveLength(2);
  });
});

describe("normalizing stored data", () => {
  it("leaves a pure sample semester alone, just flagged", () => {
    const r = normalizeState(legacySample());
    expect(r.notice).toBeNull();
    expect(r.state.subjects).toHaveLength(7);
    expect(r.state.subjects.every((x) => x.sample)).toBe(true);
    expect(r.state.slots.every((x) => x.sample)).toBe(true);
  });

  it("clears leftover sample subjects once a real timetable is saved (the reported bug)", () => {
    // What the old scan save left behind: real classes replaced the timetable, sample subjects stayed, plus an N/A row from the ERP.
    const old = legacySample();
    const state: AppState = {
      ...old,
      slots: [slot("SPC"), slot("COA", "Tue"), slot("EM-III", "Wed")],
      subjects: [...old.subjects, sub("SPC"), sub("COA"), sub("EM-III"), sub("N/A", 2, 2)],
    };
    const r = parseStateWithNotice(JSON.parse(JSON.stringify(state)));
    expect(names(r.state.subjects)).toEqual(["SPC", "COA", "EM-III"]);
    expect(r.state.slots).toHaveLength(3);
    expect(r.notice).toMatch(/Sample data cleared/);
  });

  it("keeps an N/A subject that has classes, and drops one that doesn't", () => {
    const r = normalizeState({ ...emptyState(), subjects: [sub("N/A", 2, 2), sub("NA", 1, 1)], slots: [slot("NA")] });
    expect(names(r.state.subjects)).toEqual(["NA"]);
    expect(r.notice).toBeNull();
  });

  it("survives a round trip through storage with the flag intact", () => {
    const r = parseStateWithNotice(JSON.parse(JSON.stringify(sampleState())));
    expect(r.state.subjects.every((x) => x.sample === true)).toBe(true);
    const own = parseStateWithNotice(JSON.parse(JSON.stringify({ ...emptyState(), subjects: [sub("SPC", 3, 4)], slots: [slot("SPC")] })));
    expect("sample" in own.state.subjects[0]).toBe(false);
  });
});

describe("planning a timetable save", () => {
  it("a scan over the sample semester replaces it completely", () => {
    const plan = planTimetableSave(sampleState(), null, [slot("SPC"), slot("Data Structures", "Tue")]);
    expect(plan.sampleCleared).toBe(true);
    expect(plan.orphans).toEqual([]);
    // Data Structures is in the real timetable too, but its sample counts are gone.
    expect(plan.subjects.map((x) => [x.name, x.attended, x.total])).toEqual([
      ["SPC", 0, 0],
      ["Data Structures", 0, 0],
    ]);
  });

  it("keeps the user's counts and asks about subjects that lost all their classes", () => {
    const prev = { subjects: [sub("SPC", 32, 40), sub("COA", 30, 36), sub("Elective", 5, 6)], slots: [slot("SPC"), slot("COA", "Tue")] };
    const plan = planTimetableSave(prev, null, [slot("SPC", "Wed"), slot("DBMS", "Thu")]);
    expect(plan.sampleCleared).toBe(false);
    // Elective never had classes, so it isn't asked about.
    expect(names(plan.orphans)).toEqual(["COA"]);
    expect(plan.subjects.map((x) => [x.name, x.attended, x.total])).toEqual([
      ["SPC", 32, 40],
      ["COA", 30, 36],
      ["Elective", 5, 6],
      ["DBMS", 0, 0],
    ]);
    expect(names(withoutOrphans(plan))).toEqual(["SPC", "Elective", "DBMS"]);
  });

  it("manual editor: tweaking only the sample keeps it sample", () => {
    const s = sampleState();
    const subjects = s.subjects.map((x) => ({ id: x.id, name: x.name, attended: x.attended, total: x.total })); // the editor strips flags
    const plan = planTimetableSave(s, subjects, s.slots.slice(1));
    expect(plan.sampleCleared).toBe(false);
    expect(plan.subjects.every((x) => x.sample)).toBe(true);
    expect(plan.orphans).toEqual([]);
  });

  it("manual editor: adding a real class clears the untouched sample, keeps what the user edited", () => {
    const s = sampleState();
    const subjects = s.subjects.map((x, i) => ({ id: x.id, name: i === 0 ? "My DS" : x.name, attended: x.attended, total: x.total }));
    const slots = [...s.slots.map((x, i) => (i === 0 ? { ...x, subject: "My DS" } : x)), slot("SPC", "Sat")];
    const plan = planTimetableSave(s, subjects, slots);
    expect(plan.sampleCleared).toBe(true);
    expect(plan.subjects.map((x) => [x.name, x.attended, x.total, !!x.sample])).toEqual([
      ["My DS", 36, 46, false],
      ["SPC", 0, 0, false],
    ]);
    expect(plan.slots.map((x) => x.subject)).toEqual(["My DS", "SPC"]);
  });
});

describe("ERP import over sample data", () => {
  it("drops the sample, then applies the ERP counts, skipping N/A and empty rows", () => {
    const r = importErp(sampleState().subjects, sampleState().slots, [
      { course: "Structured Programming Concepts", attended: 32, delivered: 40, subjectId: null },
      { course: "N/A", attended: 2, delivered: 2, subjectId: null },
      { course: "Indian Knowledge System", attended: 0, delivered: 0, subjectId: null },
    ]);
    expect(r.sampleCleared).toBe(true);
    expect(r.slots).toEqual([]);
    expect(r.subjects.map((x) => [x.name, x.attended, x.total])).toEqual([["Structured Programming Concepts", 32, 40]]);
  });

  it("leaves the user's own data alone when there's no sample", () => {
    const r = importErp([sub("SPC", 1, 2)], [slot("SPC")], [{ course: "SPC", attended: 30, delivered: 40, subjectId: "id-SPC" }]);
    expect(r.sampleCleared).toBe(false);
    expect(r.subjects.map((x) => [x.name, x.attended, x.total])).toEqual([["SPC", 30, 40]]);
    expect(r.slots).toHaveLength(1);
  });
});

describe("course codes saved inside subject names", () => {
  const subj = (id: string, name: string, extra: Partial<SubjectRecord> = {}): SubjectRecord => ({ id, name, attended: 10, total: 12, own: true, ...extra });
  const slot = (id: string, subject: string): TimetableSlot => ({ id, day: "Mon", subject, startTime: "09:00", endTime: "10:00", lectureWeight: 1 });

  it("moves the code out of the name, and timetable classes follow the rename", () => {
    const out = splitStoredCodes([subj("a", "26CSE0105-Structured Programming Concepts"), subj("b", "Operating Systems")], [slot("s1", "26CSE0105-Structured Programming Concepts"), slot("s2", "Operating Systems")]);
    expect(out.subjects[0]).toMatchObject({ id: "a", name: "Structured Programming Concepts", code: "26CSE0105", attended: 10, total: 12 });
    expect(out.subjects[1]).toEqual(subj("b", "Operating Systems"));
    expect(out.slots.map((t) => t.subject)).toEqual(["Structured Programming Concepts", "Operating Systems"]);
  });

  it("doesn't merge into a subject that already has the clean name", () => {
    const subjects = [subj("a", "26CSE0107-Data Structures"), subj("b", "Data Structures")];
    expect(splitStoredCodes(subjects, []).subjects).toEqual(subjects);
  });

  it("runs when saved data loads, and only once", () => {
    const state: AppState = { ...emptyState(), subjects: [subj("a", "26CSE0105-Structured Programming Concepts")], slots: [slot("s1", "26CSE0105-Structured Programming Concepts")] };
    const once = normalizeState(state).state;
    expect(once.subjects[0]).toMatchObject({ name: "Structured Programming Concepts", code: "26CSE0105" });
    expect(once.slots[0].subject).toBe("Structured Programming Concepts");
    expect(normalizeState(once).state).toEqual(once);
    expect(parseStateWithNotice(JSON.parse(JSON.stringify(once))).state.subjects[0].code).toBe("26CSE0105");
  });
});

describe("sample cleanup: sample subjects whose counts drifted (the Web Technologies Lab fix)", () => {
  // Sample data saved before the `sample` flag existed is only recognised by exact name *and* counts.
  // One Present tap on the sample "Web Technologies Lab" (18/20) made it 19/21, so it no longer matched
  // and survived every cleanup. The rule: a sample name, no class in the user's own timetable, and
  // never confirmed as the user's own (`own`) → still sample.
  const drifted = () => sub("Web Technologies Lab", 19, 21);
  const realSlots = [slot("SPC"), slot("COA", "Tue")];

  it("an exact-match check misses it, the drift rule catches it", () => {
    expect(isSampleSubject(drifted())).toBe(false);
    expect(isSampleLike(drifted(), realSlots)).toBe(true);
  });

  it("matches sample names regardless of case and spacing, not by similarity", () => {
    expect(hasSampleName(sub("web technologies  lab"))).toBe(true);
    expect(hasSampleName(sub("Web Technologies"))).toBe(false);
    expect(isSampleLike(sub("Web Technologies", 19, 21), realSlots)).toBe(false);
  });

  it("is kept when the user's own timetable has a class for it", () => {
    expect(isSampleLike(drifted(), [...realSlots, slot("Web Technologies Lab", "Fri", "14:00", "17:00")])).toBe(false);
  });

  it("the sample's own class for it doesn't count as the user's", () => {
    // Exactly the sample slot: Wed 14:00–17:00, weight 3.
    const sampleSlot = { ...slot("Web Technologies Lab", "Wed", "14:00", "17:00"), lectureWeight: 3 };
    expect(isSampleSlot(sampleSlot)).toBe(true);
    expect(isSampleLike(drifted(), [...realSlots, sampleSlot])).toBe(true);
  });

  it("is kept once confirmed as the user's own (ERP import or a manual edit)", () => {
    expect(isSampleLike(sub("Web Technologies Lab", 19, 21, { own: true }), realSlots)).toBe(false);
  });

  it("doesn't count as real data, so a semester of only (drifted) sample data stays as it is", () => {
    const s = legacySample();
    const state: AppState = { ...s, subjects: s.subjects.map((x) => (x.name === "Web Technologies Lab" ? { ...x, attended: 19, total: 21 } : x)) };
    expect(hasRealData(state)).toBe(false);
    const r = normalizeState(state);
    expect(r.notice).toBeNull();
    expect(names(r.state.subjects)).toContain("Web Technologies Lab");
  });

  it("is removed on load once real data is saved next to it (the reported bug)", () => {
    const state: AppState = { ...emptyState(), subjects: [drifted(), sub("SPC", 32, 40), sub("COA", 30, 36)], slots: realSlots };
    expect(hasSample(state)).toBe(true);
    const r = parseStateWithNotice(JSON.parse(JSON.stringify(state)));
    expect(names(r.state.subjects)).toEqual(["SPC", "COA"]);
    expect(r.notice).toMatch(/Sample data cleared/);
  });

  it("clearSample removes it, but keeps a sample-named subject the user really has classes for", () => {
    const keptLab = sub("DBMS Lab", 9, 10);
    const c = clearSample([drifted(), keptLab, sub("SPC", 32, 40)], [...realSlots, slot("DBMS Lab", "Thu", "14:00", "16:00")]);
    expect(c.cleared).toBe(true);
    // COA has a real class but no subject record yet, so it gets one at 0/0.
    expect(c.subjects.map((x) => [x.name, x.attended, x.total])).toEqual([
      ["DBMS Lab", 9, 10],
      ["SPC", 32, 40],
      ["COA", 0, 0],
    ]);
  });

  it("is never offered as one of the user's subjects (scan snapping, ERP matching)", () => {
    const state = { subjects: [drifted(), sub("SPC", 32, 40)], slots: realSlots };
    expect(names(ownSubjects(state))).toEqual(["SPC"]);
    // An ERP row named like the sample lab becomes a new subject instead of updating the sample one.
    expect(matchCourses([{ course: "Web Technologies Lab" }], state.subjects, state.slots)[0].subjectId).toBeNull();
    const own = [sub("Web Technologies Lab", 19, 21, { own: true })];
    expect(matchCourses([{ course: "Web Technologies Lab" }], own, realSlots)[0].subjectId).toBe(own[0].id);
  });
});

describe("asking before a scan replaces the timetable", () => {
  it("counts only the user's own classes — replacing the sample needs no warning", () => {
    expect(ownClassCount(sampleState().slots)).toBe(0);
    expect(ownClassCount(legacySample().slots)).toBe(0);
    expect(ownClassCount([slot("SPC"), slot("COA", "Tue")])).toBe(2);
    expect(ownClassCount([...sampleState().slots, slot("SPC", "Sat")])).toBe(1);
    expect(ownClassCount([])).toBe(0);
  });
});
