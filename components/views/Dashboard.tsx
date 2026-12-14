"use client";

import { useMemo, useState } from "react";
import { applyMark, buildRecoveryPlan, fmtDate, fmtPct, overallStats, startOfToday, subjectKey, subjectStats, type Health } from "@/lib/attendance";
import { BUDDY_ART, BUDDY_LABEL, buddyMood, bufferBadge, type BuddyMood } from "@/lib/buddy";
import { useStore } from "@/lib/store";
import { recordMark, undoMark, useStreak } from "@/lib/streak";
import type { SubjectRecord, ViewId } from "@/lib/types";
import { Art } from "../aero/Art";
import { GelButton } from "../aero/GelButton";
import { InlineGlyph } from "../aero/Icons";
import { LiquidTube } from "../aero/Liquid";
import { useToast } from "../aero/Toast";
import { Window } from "../aero/Window";
import { StreakRecorder } from "../retro/StreakRecorder";
import { WinampMeter } from "../retro/WinampMeter";
import { NAV } from "../aero/Taskbar";
import { useDesk } from "../aero/Desktop";
import { DeleteSubject } from "./DeleteSubject";

export const HEALTH_LABEL: Record<Health, string> = { safe: "Safe", ontrack: "On track", below: "Below target" };

export function HealthPill({ health }: { health: Health }) {
  return <span className={`pill pill-${health}`}>{HEALTH_LABEL[health]}</span>;
}

const MOOD_PILL: Record<BuddyMood, string> = { safe: "pill-safe", borderline: "pill-ontrack", below: "pill-below", none: "pill-none" };

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function Dashboard({ onNavigate }: { onNavigate: (v: ViewId) => void }) {
  const { state, isEmpty, loadSample, setSubjects, hasSample, clearSample, deleteSubject } = useStore();
  const toast = useToast();
  const desk = useDesk();
  const [deleting, setDeleting] = useState<SubjectRecord | null>(null);
  const streak = useStreak();
  const target = state.settings.target;
  const today = useMemo(() => startOfToday(), []);
  const overall = overallStats(state);
  const subjects = subjectStats(state);
  const plan = useMemo(() => buildRecoveryPlan(state, "subjects", today), [state, today]);
  const recByName = new Map(plan.subjects.map((s) => [subjectKey(s.name), s]));

  if (isEmpty) {
    return (
      <div className="mx-auto max-w-2xl pt-[4vh]">
        <Window id="welcome" title="Welcome to Aero Attendance" icon={<Art name="msn-glass" h={24} />}>
          <div className="flex flex-col items-center gap-5 py-2 text-center sm:flex-row sm:text-left">
            <div className="flex shrink-0 items-end">
              <Art name="msn-buddies" h={120} />
              <Art name="blue-cat" h={96} className="-ml-4" />
            </div>
            <div className="space-y-3">
              <p className="text-lg leading-snug font-semibold">Know exactly how many classes you can skip — and how many you can’t.</p>
              <p className="text-sm text-ink-soft">
                Drop a screenshot of your timetable and your ERP attendance page onto the CDs. The app reads them, lets you fix anything it got wrong, then plans your recovery and
                your safe bunks. Everything stays on this device.
              </p>
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                <GelButton icon={<Art name="cd-music-note" h={20} />} onClick={() => onNavigate("upload")}>
                  Upload &amp; Sync
                </GelButton>
                <GelButton
                  tone="silver"
                  icon={<Art name="star" h={20} />}
                  onClick={() => {
                    loadSample();
                    toast("Sample semester loaded — explore away.", "success");
                  }}
                >
                  Load sample data
                </GelButton>
                <GelButton tone="silver" icon={<Art name="flip-phone" h={20} />} onClick={desk.importBackup}>
                  Restore a backup
                </GelButton>
              </div>
            </div>
          </div>
        </Window>
      </div>
    );
  }

  const op = plan.overall;
  const headline =
    overall.health === "below"
      ? `ATTEND THE NEXT ${overall.needed} LECTURES${op.recoveryDate ? ` — BACK TO ${target}% ON ${fmtDate(op.recoveryDate).toUpperCase()}` : ""}`
      : `${overall.skips} SAFE SKIPS LEFT OVERALL`;

  const viewIdx = NAV.findIndex((n) => n.id === "dashboard");
  const mark = (id: string, name: string, present: boolean) => {
    setSubjects((list) => applyMark(list, id, present));
    const markId = recordMark(present);
    // A mis-tap shouldn't cost a lecture: offer to take this exact tap back (counts and streak).
    toast(`${name}: marked ${present ? "Present" : "Absent"}.`, "info", {
      action: {
        label: "Undo",
        onClick: () => {
          // undoMark refuses once the data has been reset or restored since, so a stale toast can't touch it.
          if (undoMark(markId)) setSubjects((list) => applyMark(list, id, present, true));
        },
      },
    });
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      {hasSample && (
        <div className="glass flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm" style={{ borderRadius: 16 }} role="note">
          <Art name="star" h={24} />
          <p className="min-w-0 flex-1">
            <b>You’re looking at sample data.</b> <span className="text-ink-soft">It’s cleared automatically when you save your own timetable or attendance.</span>
          </p>
          <GelButton
            size="sm"
            tone="silver"
            icon={<Art name="recycle-bin-pixel" h={18} />}
            onClick={() => {
              clearSample();
              toast("Sample data cleared.", "success");
            }}
          >
            Clear sample data
          </GelButton>
        </div>
      )}
      {/* ── Winamp overall meter + Sound Recorder streak ── */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
        <div className="min-w-0 flex-[1.9] space-y-3">
          <WinampMeter
            pct={overall.pct}
            target={target}
            health={overall.health}
            attended={overall.attended}
            total={overall.total}
            streak={streak.current}
            best={streak.best}
            marquee={`AERO ATTENDANCE  ★  ${fmtPct(overall.pct)} OVERALL  ★  ${headline}`}
            bars={subjects.filter((s) => s.total > 0).map((s) => ({ name: s.name, pct: s.pct, health: s.health }))}
            onButton={(b) => {
              if (b === "play") onNavigate("recovery");
              else if (b === "pause") onNavigate("skip");
              else if (b === "eject") onNavigate("upload");
              else if (b === "playlist") onNavigate("timetable");
              else onNavigate(NAV[(viewIdx + (b === "next" ? 1 : NAV.length - 1)) % NAV.length].id);
            }}
          />
          <div className="glass-inset flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm">
            <HealthPill health={overall.health} />
            {overall.health === "below" ? (
              <p>
                Attend the next <b className="text-[#c8411f]">{plural(overall.needed, "lecture")}</b> in a row to reach {target}% overall
                {op.recoveryDate ? (
                  <>
                    {" "}
                    — <b>{plural(op.calendarDays ?? 0, "calendar day")}</b>, on <b>{fmtDate(op.recoveryDate)}</b>.
                  </>
                ) : state.slots.length === 0 ? (
                  ". Add your timetable to see the date."
                ) : (
                  " — more than a year of classes away."
                )}
              </p>
            ) : (
              <p>
                You can safely miss <b className="text-[#12922a]">{plural(overall.skips, "lecture")}</b> overall and stay at or above {target}%.
              </p>
            )}
          </div>
        </div>
        <div className="w-full max-w-[400px] shrink-0 self-center lg:w-[34%] lg:self-start">
          <StreakRecorder streak={streak} />
        </div>
      </div>

      {/* ── Subjects ── */}
      <Window
        id="subjects"
        title={`Subjects (${subjects.length})`}
        icon={<Art name="msn-buddies" h={24} />}
        actions={
          <GelButton size="sm" tone="silver" onClick={() => onNavigate("timetable")} icon={<Art name="notepad" h={18} />}>
            Edit timetable
          </GelButton>
        }
      >
        {subjects.length === 0 ? (
          <p className="text-sm text-ink-soft">No attendance counts yet. Upload your ERP screenshot in Upload &amp; Sync.</p>
        ) : (
          <ul className="grid gap-3 xl:grid-cols-2">
            {subjects.map((s, i) => {
              const rec = recByName.get(subjectKey(s.name));
              const id = state.subjects[i].id;
              const mood = buddyMood(s.attended, s.total, target);
              const badge = bufferBadge(s.skips);
              return (
                <li key={id} className="glass-inset flex gap-3 p-3.5">
                  <div className="flex w-[58px] shrink-0 flex-col items-center gap-1 pt-0.5">
                    <Art name={BUDDY_ART[mood]} h={60} alt={`${BUDDY_LABEL[mood]} buddy`} className="h-[60px] w-auto object-contain" />
                    {badge && <Art name={badge.art} h={30} alt={badge.label} className="h-[30px] w-auto" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <h3 className="min-w-0 leading-snug font-semibold break-words">
                        {s.name}
                        {state.subjects[i].code && <span className="ml-1.5 align-middle text-[0.7rem] font-normal text-ink-faint tabular-nums">{state.subjects[i].code}</span>}
                      </h3>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className={`pill ${MOOD_PILL[mood]}`}>{BUDDY_LABEL[mood]}</span>
                        <button
                          type="button"
                          className="gel gel-silver gel-icon"
                          aria-label={`Delete ${s.name}`}
                          title="Delete subject"
                          onClick={() => setDeleting(state.subjects[i])}
                        >
                          <Art name="recycle-bin-pixel" h={16} />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <LiquidTube
                        value={s.total ? s.pct : 0}
                        target={target}
                        health={s.health}
                        label={s.total ? `${s.name} attendance ${fmtPct(s.pct)}` : `${s.name}: no classes yet`}
                        className="flex-1"
                      />
                      <span className="w-[58px] text-right text-lg font-bold tabular-nums">{s.total ? fmtPct(s.pct) : "—"}</span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 text-sm">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-ink-soft tabular-nums">
                          {s.attended}/{s.total} attended{s.weeklyLectures ? ` · ${s.weeklyLectures}/week` : ""}
                        </p>
                        {s.total === 0 ? null : s.health === "below" ? (
                          <p>
                            <b className="text-[#c8411f]">Attend {plural(s.needed, "lecture")}</b>
                            {rec?.unreachable ? (
                              <span className="text-ink-soft"> · not in your timetable</span>
                            ) : rec?.recoveryDate ? (
                              <span className="text-ink-soft">
                                {" "}
                                · {plural(rec.calendarDays ?? 0, "day")}, by {fmtDate(rec.recoveryDate)}
                              </span>
                            ) : null}
                          </p>
                        ) : (
                          <p>
                            <b className="text-[#12922a]">{plural(s.skips, "safe skip")}</b>
                            <span className="text-ink-soft"> left</span>
                          </p>
                        )}
                      </div>
                      <div className="flex gap-1.5">
                        <GelButton size="sm" tone="emerald" aria-label={`Mark one ${s.name} lecture attended`} onClick={() => mark(id, s.name, true)} icon={<InlineGlyph glyph="plus" size={12} />}>
                          Present
                        </GelButton>
                        <GelButton size="sm" tone="coral" aria-label={`Mark one ${s.name} lecture missed`} onClick={() => mark(id, s.name, false)} icon={<InlineGlyph glyph="minus" size={12} />}>
                          Absent
                        </GelButton>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Window>

      {/* ── Backup: everything lives in localStorage, so offer a file copy where people actually look ── */}
      <div className="glass flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm" style={{ borderRadius: 16 }}>
        <Art name="nokia" h={26} />
        <p className="min-w-0 flex-1">
          <b>Back up your data.</b> <span className="text-ink-soft">It’s stored only in this browser; clearing it wipes your timetable, attendance and streak.</span>
        </p>
        <div className="flex gap-2">
          <GelButton size="sm" icon={<Art name="nokia" h={18} />} onClick={desk.exportBackup}>
            Export
          </GelButton>
          <GelButton size="sm" tone="silver" icon={<Art name="flip-phone" h={18} />} onClick={desk.importBackup}>
            Import
          </GelButton>
        </div>
      </div>

      <DeleteSubject
        subject={deleting}
        classes={deleting ? state.slots.filter((sl) => subjectKey(sl.subject) === subjectKey(deleting.name)).length : 0}
        onCancel={() => setDeleting(null)}
        onConfirm={(sub) => {
          deleteSubject(sub.id);
          setDeleting(null);
          toast(`Deleted ${sub.name}.`, "success");
        }}
      />
    </div>
  );
}
