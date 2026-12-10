import type { AppState, SubjectRecord, TimetableSlot } from "./types";
import { uid } from "./attendance";

const S = (name: string, attended: number, total: number): SubjectRecord => ({
  id: uid(),
  name,
  attended,
  total,
});

const T = (
  day: TimetableSlot["day"],
  subject: string,
  startTime: string,
  endTime: string,
  lectureWeight = 1,
): TimetableSlot => ({ id: uid(), day, subject, startTime, endTime, lectureWeight });

/** A believable second-year engineering semester: some subjects safe, some in trouble. */
export function sampleState(): AppState {
  return {
    version: 1,
    subjects: [
      S("Data Structures", 36, 46),
      S("Database Management Systems", 27, 40),
      S("Operating Systems", 31, 42),
      S("Discrete Mathematics", 29, 44),
      S("Computer Networks", 33, 41),
      S("DBMS Lab", 14, 22),
      S("Web Technologies Lab", 18, 20),
    ],
    slots: [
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
    ],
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
