import { addDays, buildRecoveryPlan, fmtDate, fmtPct, overallStats, rankLectureSkips, safeBunkDays, subjectStats } from "./attendance";
import type { Streak } from "./streak";
import type { AppState } from "./types";

/** Short, data-driven bunk + streak advice for the blue cat mascot. */
export function buildTips(state: AppState, streak: Streak, today: Date): string[] {
  if (state.subjects.length === 0) {
    return [
      "Meow! Drop your timetable and ERP screenshots on the CDs in Upload & Sync — or load the sample semester to look around.",
      "Drag the green pill on the media player in the taskbar to set your target percentage.",
    ];
  }
  const tips: string[] = [];
  const target = state.settings.target;
  const o = overallStats(state);
  const tomorrow = addDays(today, 1);

  if (o.health === "below") tips.push(`Overall you're at ${fmtPct(o.pct)}. Attend the next ${o.needed} lecture${o.needed === 1 ? "" : "s"} in a row to get back to ${target}%.`);
  else tips.push(`Overall ${fmtPct(o.pct)} — you could miss ${o.skips} lecture${o.skips === 1 ? "" : "s"} and still sit at ${target}%.`);

  const plan = buildRecoveryPlan(state, "subjects", today);
  const worst = subjectStats(state)
    .filter((s) => s.needed > 0)
    .sort((a, b) => b.needed - a.needed)[0];
  if (worst) {
    const rec = plan.subjects.find((s) => s.name === worst.name);
    tips.push(
      `Don't bunk ${worst.name} — it needs ${worst.needed} more lecture${worst.needed === 1 ? "" : "s"}${rec?.recoveryDate ? ` and is back on track by ${fmtDate(rec.recoveryDate)}` : ""}.`,
    );
  }

  if (state.slots.length > 0) {
    const safeSkip = rankLectureSkips(state, tomorrow, 5).find((r) => r.safe);
    if (safeSkip)
      tips.push(
        `Safest bunk coming up: ${safeSkip.subject} on ${fmtDate(safeSkip.lecture.date)} at ${safeSkip.lecture.slot.startTime} — ${safeSkip.margin} spare after.`,
      );
    const day = safeBunkDays(state, tomorrow, 10).find((d) => d.ok);
    tips.push(day ? `${fmtDate(day.date, { weekday: "long", day: "numeric", month: "short" })} is a full safe bunk day. Purrfect for a lie-in.` : "No whole day is safe to bunk in the next two weeks — skip single lectures instead.");
  }

  if (streak.current > 0) tips.push(`${streak.current}-lecture streak! Your best is ${streak.best}.${streak.best < 5 ? ` ${5 - streak.best} more for the gold star badge.` : streak.best < 10 ? ` ${10 - streak.best} more for the ramune badge.` : ""}`);
  else if (streak.history.length) tips.push("Streak reset. Tap Present on the Dashboard after each class to start a new one.");
  else tips.push("Tap Present or Absent on a subject after each class — I'll keep your streak on the Sound Recorder.");

  return tips;
}
