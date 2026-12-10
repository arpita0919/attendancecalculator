export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type DayName = (typeof DAYS)[number];

/** One recurring class in the weekly timetable. */
export interface TimetableSlot {
  id: string;
  day: DayName;
  subject: string;
  startTime: string; // "HH:MM" 24h
  endTime: string; // "HH:MM" 24h
  /** How many attendance lectures this class counts as (labs are usually 2 or 3). */
  lectureWeight: number;
}

/** Attendance counts for one subject, as shown in the college ERP. */
export interface SubjectRecord {
  id: string;
  name: string;
  attended: number;
  total: number;
}

export interface AppSettings {
  /** Target attendance as a whole percentage, e.g. 75. */
  target: number;
  /** Holiday dates as ISO "YYYY-MM-DD". */
  holidays: string[];
  /** Whether Saturday classes run (Sunday is always off). */
  saturdayIsWorking: boolean;
}

export interface AppState {
  version: 1;
  slots: TimetableSlot[];
  subjects: SubjectRecord[];
  settings: AppSettings;
  updatedAt: string | null;
}

/** What the vision API returns for each upload type. */
export interface ParsedTimetable {
  type: "timetable";
  entries: Omit<TimetableSlot, "id">[];
  notes: string | null;
}

export interface ParsedErp {
  type: "erp_attendance";
  subjects: {
    subject: string;
    attended: number;
    total: number;
    currentPercentage: number | null;
  }[];
  notes: string | null;
}

export type ParseResult = ParsedTimetable | ParsedErp;

export type ViewId = "dashboard" | "upload" | "timetable" | "recovery" | "skip";

export type SimChoice = "attend" | "skip" | "cancelled";
