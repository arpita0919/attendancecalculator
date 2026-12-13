import type { AppState, SubjectRecord, TimetableSlot } from "./types";
import { uid } from "./attendance";

type SampleSubject = Pick<SubjectRecord, "name" | "attended" | "total">;
type SampleSlot = Omit<TimetableSlot, "id" | "sample">;

/** A believable second-year engineering semester: some subjects safe, some in trouble. */
export const SAMPLE_SUBJECTS: readonly SampleSubject[] = [
  { name: "Data Structures", attended: 36, total: 46 },
  { name: "Database Management Systems", attended: 27, total: 40 },
  { name: "Operating Systems", attended: 31, total: 42 },
  { name: "Discrete Mathematics", attended: 29, total: 44 },
  { name: "Computer Networks", attended: 33, total: 41 },
  { name: "DBMS Lab", attended: 14, total: 22 },
  { name: "Web Technologies Lab", attended: 18, total: 20 },
];

const T = (day: TimetableSlot["day"], subject: string, startTime: string, endTime: string, lectureWeight = 1): SampleSlot => ({
  day,
  subject,
  startTime,
  endTime,
  lectureWeight,
});

export const SAMPLE_SLOTS: readonly SampleSlot[] = [
  T("Mon", "Data Structures", "09:00", "10:00"),
  T("Mon", "Discrete Mathematics", "10:00", "11:00"),
  T("Mon", "Operating Systems", "11:15", "12:15"),
  T("Mon", "DBMS Lab", "14:00", "16:00", 2),
  T("Tue", "Database Management Systems", "09:00", "10:00"),
  T("Tue", "Computer Networks", "10:00", "11:00"),
  T("Tue", "Discrete Mathematics", "11:15", "12:15"),
  T("Tue", "Data Structures", "12:15", "13:15"),
  T("Wed", "Operating Systems", "09:00", "10:00"),
  T("Wed", "Database Management Systems", "10:00", "11:00"),
  T("Wed", "Web Technologies Lab", "14:00", "17:00", 3),
  T("Thu", "Computer Networks", "09:00", "10:00"),
  T("Thu", "Discrete Mathematics", "10:00", "11:00"),
  T("Thu", "Data Structures", "11:15", "12:15"),
  T("Thu", "Database Management Systems", "12:15", "13:15"),
  T("Fri", "Operating Systems", "09:00", "10:00"),
  T("Fri", "Computer Networks", "10:00", "11:00"),
  T("Fri", "Discrete Mathematics", "11:15", "12:15"),
  T("Fri", "DBMS Lab", "14:00", "16:00", 2),
];

/** The sample semester; every subject and class carries `sample: true` so real data can replace it. */
export function sampleState(): AppState {
  return {
    version: 1,
    subjects: SAMPLE_SUBJECTS.map((s) => ({ id: uid(), ...s, sample: true })),
    slots: SAMPLE_SLOTS.map((s) => ({ id: uid(), ...s, sample: true })),
    settings: { target: 75, holidays: [], saturdayIsWorking: false },
    updatedAt: null,
  };
}

export function emptyState(): AppState {
  return {
    version: 1,
    subjects: [],
    slots: [],
    settings: { target: 75, holidays: [], saturdayIsWorking: false },
    updatedAt: null,
  };
}
