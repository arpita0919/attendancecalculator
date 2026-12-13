"use client";

import { useMemo, useState } from "react";
import { addDays, buildRecoveryPlan, fmtDate, fmtPct, fromISO, startOfToday, toISO, type PlanMode } from "@/lib/attendance";
import { BUDDY_ART, buddyMood } from "@/lib/buddy";
import { useStore } from "@/lib/store";
import type { ViewId } from "@/lib/types";
import { Art } from "../aero/Art";
import { dragProps, useDesk } from "../aero/Desktop";
import { GelButton } from "../aero/GelButton";
import { InlineGlyph } from "../aero/Icons";
import { Window } from "../aero/Window";
import { HelpTopicsFrame, type HelpTab } from "../retro/HelpTopicsFrame";

const PAGE = 30;

export function RecoveryPlan({ onNavigate }: { onNavigate: (v: ViewId) => void }) {
  const { state } = useStore();
  const desk = useDesk();
  const [mode, setMode] = useState<PlanMode>("subjects");
  const [tab, setTab] = useState<HelpTab>("contents");
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [shown, setShown] = useState(PAGE);
  const today = useMemo(() => startOfToday(), []);
  const plan = useMemo(() => buildRecoveryPlan(state, mode, today), [state, mode, today]);
  const target = state.settings.target;
  const unreachable = plan.subjects.filter((s) => s.unreachable);

  if (state.subjects.length === 0) {
    return (
      <Window id="rec-empty" title="Recovery plan" icon={<Art name="clover" h={24} />} className="mx-auto max-w-xl">
        <p className="mb-3 text-sm">Add your attendance and timetable first — the plan walks your real weekly schedule forward day by day.</p>
        <GelButton onClick={() => onNavigate("upload")} icon={<Art name="cd-music-note" h={20} />}>
          Go to Upload &amp; Sync
        </GelButton>
      </Window>
    );
  }

  return (
    <HelpTopicsFrame
      title="Recovery Plan"
      tab={tab}
      onTabChange={setTab}
      tabLabels={{ contents: "your plan and the day-by-day checklist", index: "recovery date for every subject", find: "holidays and breaks to skip over" }}
      hint="Click Open to unfold the whole checklist."
      openLabel="Open the full day-by-day checklist"
      onOpen={() => {
        setTab("contents");
        setShown(Math.max(PAGE, plan.days.length));
      }}
      onCancel={() => onNavigate("dashboard")}
      onHelp={desk.toggleTips}
    >
      {(t) =>
        t === "contents" ? (
          <div className="space-y-5">
            <Window
              id="rec"
              title="Recovery plan"
              icon={<Art name="clover" h={22} />}
              actions={
                <div className="seg" role="group" aria-label="Plan goal">
                  <button type="button" aria-pressed={mode === "subjects"} onClick={() => setMode("subjects")}>
                    Every subject
                  </button>
                  <button type="button" aria-pressed={mode === "overall"} onClick={() => setMode("overall")}>
                    Overall only
                  </button>
                </div>
              }
            >
              <p className="mb-4 text-sm text-ink-soft">
                {mode === "subjects"
                  ? `Gets every subject to ${target}% — the stricter goal most colleges enforce.`
                  : `Gets your combined attendance to ${target}%, ignoring individual subjects.`}{" "}
                Starts tomorrow, skips Sundays{state.settings.saturdayIsWorking ? "" : ", Saturdays"} and your holidays, and assumes you attend every class.
              </p>

              {state.slots.length === 0 ? (
                <div className="glass-inset p-3 text-sm">
                  No timetable yet, so there are no dates to plan.{" "}
                  <button type="button" className="font-semibold text-[#0784bd] underline" onClick={() => onNavigate("upload")}>
                    Add your timetable
                  </button>
                  .
                </div>
              ) : plan.alreadyMet ? (
                <div className="glass-inset flex items-center gap-3 p-4">
                  <Art name="msn-green" h={48} />
                  <div>
                    <p className="font-semibold">You’re already at {target}%{mode === "subjects" ? " in every subject you can attend" : " overall"}.</p>
                    <p className="text-sm text-ink-soft">Nothing to recover. See the Skip Advisor for how much buffer you have.</p>
                  </div>
                </div>
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <Stat label="Target reached" value={plan.recoveryDate ? fmtDate(plan.recoveryDate, { day: "numeric", month: "short" }) : "1 yr+"} sub={plan.recoveryDate ? fmtDate(plan.recoveryDate, { weekday: "long" }) : "beyond the plan"} tone="emerald" />
                    <Stat label="Calendar days" value={plan.calendarDays != null ? String(plan.calendarDays) : "—"} sub="from today" />
                    <Stat label="Class days" value={String(plan.classDays)} sub="days with classes" />
                    <Stat label="Lectures to attend" value={String(plan.lecturesAttended)} sub="in this plan" tone="coral" />
                  </dl>
                  {plan.horizonHit && <p className="mt-3 text-sm font-semibold text-[#c8411f]">Even attending everything, the target isn’t reachable within a year at the current timetable.</p>}
                </>
              )}

              {unreachable.length > 0 && (
                <div className="mt-4 flex gap-3 rounded-lg border border-[#ffc9a8] bg-[#fff3ea]/90 p-3 text-sm">
                  <Art name="msn-glass" h={32} />
                  <p>
                    <b>{unreachable.map((s) => s.name).join(", ")}</b> {unreachable.length === 1 ? "is" : "are"} below {target}% but never appear in your timetable, so the plan can’t lift
                    {unreachable.length === 1 ? " it" : " them"}. Check the subject names match on the Timetable screen.
                  </p>
                </div>
              )}
            </Window>

            {!plan.alreadyMet && plan.days.length > 0 && (
              <Window id="checklist" title="Day-by-day checklist" icon={<Art name="notepad" h={22} />}>
                <ol className="space-y-3">
                  {plan.days.slice(0, shown).map((d, i) => {
                    const isLast = i === plan.days.length - 1;
                    return (
                      <li key={d.date} className={`glass-inset p-3 ${isLast ? "ring-2 ring-[#3fcf4a]/70" : ""}`}>
                        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <h3 className="font-semibold">{fmtDate(d.date, { weekday: "long", day: "numeric", month: "short" })}</h3>
                          <span className="text-xs font-semibold text-ink-faint">
                            day {d.dayIndex} · class day {i + 1}
                          </span>
                          <span className="ml-auto text-sm font-semibold text-ink-soft tabular-nums">overall → {fmtPct(d.overallAfter)}</span>
                        </div>
                        <ul className="space-y-1">
                          {d.classes.map((c) => {
                            const key = `${d.date}|${c.slot.id}`;
                            return (
                              <li key={key}>
                                <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 hover:bg-white/60">
                                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-[#3fcf4a]" checked={!!checked[key]} onChange={(e) => setChecked((s) => ({ ...s, [key]: e.target.checked }))} />
                                  <span className="w-[86px] shrink-0 text-xs text-ink-soft tabular-nums">
                                    {c.slot.startTime}–{c.slot.endTime}
                                  </span>
                                  <span className={`min-w-0 flex-1 text-sm break-words ${checked[key] ? "text-ink-faint line-through" : "font-semibold"}`}>
                                    {c.subject}
                                    {c.weight > 1 && <span className="ml-1 text-xs font-normal text-ink-soft">×{c.weight}</span>}
                                  </span>
                                  <span className={`pill ${c.required ? "pill-below" : "pill-safe"} shrink-0`}>{c.required ? "Must attend" : "Optional"}</span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                        {(d.crossed.length > 0 || d.overallCrossed) && (
                          <p className="mt-2 flex flex-wrap gap-1.5">
                            {d.overallCrossed && <span className="pill pill-ontrack">Overall crosses {target}%</span>}
                            {d.crossed.map((n) => (
                              <span key={n} className="pill pill-safe">
                                {n} crosses {target}%
                              </span>
                            ))}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {plan.days.length > shown && (
                  <div className="mt-3 flex justify-center">
                    <GelButton tone="silver" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                      Show {Math.min(PAGE, plan.days.length - shown)} more days
                    </GelButton>
                  </div>
                )}
              </Window>
            )}
          </div>
        ) : t === "index" ? (
          <Window id="per-subject" title="Per subject" icon={<Art name="msn-buddies" h={22} />}>
            <ul className="grid gap-2 md:grid-cols-2">
              {plan.subjects.map((s) => {
                const subj = state.subjects.find((x) => x.name === s.name);
                const mood = subj ? buddyMood(subj.attended, subj.total, target) : "below";
                return (
                  <li key={s.name} className="glass-inset flex items-center gap-3 p-2.5 text-sm">
                    <Art name={BUDDY_ART[mood]} h={40} className="h-[40px] w-auto" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 font-semibold break-words">{s.name}</span>
                        <span className={`font-bold tabular-nums ${s.needed > 0 ? "text-[#c8411f]" : "text-[#12922a]"}`}>{mood === "none" ? "—" : fmtPct(s.pct)}</span>
                      </div>
                      <p className="text-ink-soft">
                        {mood === "none"
                          ? "No classes yet"
                          : s.needed === 0
                          ? `At or above ${target}%`
                          : `${s.needed} lecture${s.needed === 1 ? "" : "s"} needed${
                              s.unreachable
                                ? " · not in timetable"
                                : s.recoveryDate
                                  ? ` · ${s.calendarDays} day${s.calendarDays === 1 ? "" : "s"}, by ${fmtDate(s.recoveryDate)}`
                                  : state.slots.length
                                    ? " · 1 yr+"
                                    : ""
                            }`}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Window>
        ) : (
          <Holidays />
        )
      }
    </HelpTopicsFrame>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "emerald" | "coral" }) {
  const color = tone === "emerald" ? "text-[#12922a]" : tone === "coral" ? "text-[#c8411f]" : "text-ink";
  return (
    <div className="glass-inset p-3 text-center">
      <dt className="text-xs font-semibold text-ink-soft">{label}</dt>
      <dd className={`text-2xl leading-tight font-bold tabular-nums ${color}`}>{value}</dd>
      <dd className="text-xs text-ink-faint">{sub}</dd>
    </div>
  );
}

function Holidays() {
  const { state, updateSettings } = useStore();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const todayISO = toISO(startOfToday());
  const list = [...state.settings.holidays].sort();
  const upcoming = list.filter((d) => d >= todayISO);
  const past = list.length - upcoming.length;

  const add = () => {
    if (!from) return;
    const end = to && to >= from ? to : from;
    const days: string[] = [];
    for (let d = fromISO(from); toISO(d) <= end && days.length < 120; d = addDays(d, 1)) days.push(toISO(d));
    updateSettings({ holidays: [...new Set([...state.settings.holidays, ...days])] });
    setFrom("");
    setTo("");
  };

  return (
    <Window id="holidays" title="Holidays & breaks" icon={<Art name="bliss-mini" h={20} />}>
      <p className="mb-3 text-sm text-ink-soft">No classes on these dates — the plan and the skip advisor step over them. Drag a date onto the Recycle Bin to remove it.</p>
      <div className="grid max-w-md grid-cols-2 gap-2">
        <label className="text-xs font-semibold">
          From
          <input type="date" className="aero-input mt-1 w-full" value={from} min={todayISO} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-xs font-semibold">
          To (optional)
          <input type="date" className="aero-input mt-1 w-full" value={to} min={from || todayISO} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <GelButton size="sm" className="mt-2" disabled={!from} onClick={add} icon={<InlineGlyph glyph="plus" size={12} />}>
        Add {to && to > from ? "range" : "holiday"}
      </GelButton>
      {upcoming.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {upcoming.map((d) => (
            <li key={d} className="pill pill-ontrack !pr-1" {...dragProps({ kind: "holiday", id: d, label: `Holiday ${fmtDate(d)}` })}>
              {fmtDate(d)}
              <button
                type="button"
                aria-label={`Remove holiday ${fmtDate(d)}`}
                className="ml-0.5 grid h-4 w-4 place-items-center rounded-full hover:bg-white/80"
                onClick={() => updateSettings({ holidays: state.settings.holidays.filter((x) => x !== d) })}
              >
                <InlineGlyph glyph="x" size={10} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-ink-faint">No upcoming holidays added.</p>
      )}
      {past > 0 && (
        <button type="button" className="mt-2 text-xs font-semibold text-ink-soft underline" onClick={() => updateSettings({ holidays: upcoming })}>
          Clear {past} past date{past === 1 ? "" : "s"}
        </button>
      )}
    </Window>
  );
}
