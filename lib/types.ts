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
  /** Part of the built-in sample semester (cleared when real data arrives). */
  sample?: boolean;
}

/** Attendance counts for one subject, as shown in the college ERP. */
export interface SubjectRecord {
  id: string;
  name: string;
  attended: number;
  total: number;
  /** Part of the built-in sample semester (cleared when real data arrives). */
  sample?: boolean;
  /** Confirmed as the user's own (ERP import or a manual edit): never mistaken for sample data. */
  own?: boolean;
  /** The ERP's course code ("26CSE0105"), kept apart from the name; shown as a small label. */
  code?: string;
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

export type ViewId = "dashboard" | "upload" | "timetable" | "recovery" | "skip";

export type SimChoice = "attend" | "skip" | "cancelled";
