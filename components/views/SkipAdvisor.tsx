"use client";

import { useMemo, useState } from "react";
import { addDays, fmtDate, fmtPct, health, rankLectureSkips, safeBunkDays, simulate, startOfToday, toISO, upcomingLectures, type BunkDay, type RankedSkip } from "@/lib/attendance";
import { MAX_WEEKS, useSim } from "@/lib/sim";
import { useStore } from "@/lib/store";
import type { SimChoice, ViewId } from "@/lib/types";
import { Art } from "../aero/Art";
import { useDesk } from "../aero/Desktop";
import { GelButton } from "../aero/GelButton";
import { LiquidOrb, LiquidTube } from "../aero/Liquid";
import { useToast } from "../aero/Toast";
import { Window } from "../aero/Window";
import { HelpTopicsFrame, type HelpTab } from "../retro/HelpTopicsFrame";
import { PurrrDialog } from "../retro/PurrrDialog";
import { HealthPill } from "./Dashboard";

function fmtTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

interface BunkAsk {
  question: string;
  detail: string;
  keys: string[];
  /** Class days from tomorrow to the bunked day (1-based), so the simulator can widen to cover it. */
  classDay: number;
}

export function SkipAdvisor({ onNavigate }: { onNavigate: (v: ViewId) => void }) {
  const { state } = useStore();
  const sim = useSim();
  const desk = useDesk();
  const toast = useToast();
  const [tab, setTab] = useState<HelpTab>("contents");
  const [ask, setAsk] = useState<BunkAsk | null>(null);
  const today = useMemo(() => startOfToday(), []);
  const tomorrow = useMemo(() => addDays(today, 1), [today]);
  const target = state.settings.target;

  const bunkDays = useMemo(() => safeBunkDays(state, tomorrow, 10), [state, tomorrow]);
  const ranked = useMemo(() => rankLectureSkips(state, tomorrow, 5), [state, tomorrow]);
  const dayOrder = useMemo(() => [...new Set(upcomingLectures(state, tomorrow, 10).map((l) => l.date))], [state, tomorrow]);

  if (state.subjects.length === 0 || state.slots.length === 0) {
    return (
      <Window id="skip-empty" title="Skip advisor" icon={<Art name="star" h={24} />} className="mx-auto max-w-xl">
        <p className="mb-3 text-sm">The skip advisor needs both your attendance counts and your timetable.</p>
        <GelButton onClick={() => onNavigate("upload")} icon={<Art name="cd-music-note" h={20} />}>
          Go to Upload &amp; Sync
        </GelButton>
      </Window>
    );
  }

  const whenLabel = (iso: string) => (iso === toISO(tomorrow) ? "tomorrow" : fmtDate(iso, { weekday: "long" }));

  const askLecture = (r: RankedSkip) =>
    setAsk({
      question: `Skip ${whenLabel(r.lecture.date)}’s ${fmtTime(r.lecture.slot.startTime)} ${r.subject} lecture?`,
      detail: `${r.safe ? `Safe — ${r.margin} spare skip${r.margin === 1 ? "" : "s"} after` : `Not safe — drops below ${target}%`}; ${r.subject} goes to ${fmtPct(r.pctIfSkipped)}. This plans the skip in the What-if simulator.`,
      keys: [r.lecture.key],
      classDay: dayOrder.indexOf(r.lecture.date) + 1,
    });

  const askDay = (d: BunkDay) =>
    setAsk({
      question: `Skip all ${d.lectures} lectures ${whenLabel(d.date) === "tomorrow" ? "tomorrow" : `on ${fmtDate(d.date, { weekday: "long", day: "numeric", month: "short" })}`}?`,
      detail: d.ok ? "Every subject that day has the buffer for it. This plans the whole day as Skip in the What-if simulator." : `${d.limiting} can’t afford it — you’d drop below ${target}%. This plans it in the simulator so you can see by how much.`,
      keys: upcomingLectures(state, tomorrow, 10)
        .filter((l) => l.date === d.date)
        .map((l) => l.key),
      classDay: dayOrder.indexOf(d.date) + 1,
    });

  const confirm = (showSim: boolean) => {
    if (!ask) return;
    sim.setChoices((c) => ({ ...c, ...Object.fromEntries(ask.keys.map((k) => [k, "skip" as SimChoice])) }));
    const perWeek = state.settings.saturdayIsWorking ? 6 : 5;
    sim.ensureWeeks(Math.ceil(Math.max(1, ask.classDay) / perWeek));
    toast(`Planned in the simulator: ${ask.question.replace(/\?$/, "")}.`, "success");
    setAsk(null);
    if (showSim) setTab("find");
  };

  const safeDays = bunkDays.filter((d) => d.ok);
  const top = ranked.find((r) => r.safe) ?? ranked[0];

  return (
    <>
      <HelpTopicsFrame
        title="Skip Advisor"
        tab={tab}
        onTabChange={setTab}
        tabLabels={{ contents: "safe bunk days", index: "safest single lectures to skip", find: "what-if simulator" }}
        hint="Click Open to bunk the safest lecture coming up."
        openLabel="Open — plan the safest upcoming bunk"
        onOpen={() => top && askLecture(top)}
        onCancel={() => onNavigate("dashboard")}
        onHelp={desk.toggleTips}
      >
        {(t) =>
          t === "contents" ? (
            <Window
              id="bunk"
              title="Safe bunk days"
              icon={<Art name="bliss-mini" h={20} />}
              actions={<span className={`pill ${safeDays.length ? "pill-safe" : "pill-below"}`}>{safeDays.length} of {bunkDays.length} safe</span>}
            >
              <p className="mb-3 text-sm text-ink-soft">
                Whole days you could skip where every subject that day has enough buffer to stay at {target}% (and so does your overall). Each one assumes it’s the only day you skip —
                bunk two and re-check.
              </p>
              <ul className="space-y-2">
                {bunkDays.map((d) => (
                  <li key={d.date} className={`glass-inset flex flex-wrap items-center gap-x-3 gap-y-1.5 p-2.5 ${d.ok ? "ring-2 ring-[#3fcf4a]/60" : ""}`}>
                    <Art name={d.ok ? "msn-green" : "msn-glass"} h={34} className="h-[34px] w-auto" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{fmtDate(d.date, { weekday: "long", day: "numeric", month: "short" })}</p>
                      <p className="text-xs text-ink-soft">
                        {d.lectures} lecture{d.lectures === 1 ? "" : "s"}
                        {d.ok ? " · everyone has buffer" : d.limiting ? ` · ${d.limiting} can’t afford it` : ""}
                      </p>
                    </div>
                    <GelButton size="sm" tone={d.ok ? "emerald" : "silver"} onClick={() => askDay(d)}>
                      Bunk day…
                    </GelButton>
                    <ul className="flex w-full flex-wrap gap-1 pl-[46px]">
                      {d.subjects.map((s) => (
                        <li key={s.name} className={`pill ${s.ok ? "pill-safe" : "pill-below"}`} title={`${s.name}: needs ${s.load}, buffer ${s.buffer}`}>
                          <span className="max-w-[9rem] truncate">{s.name}</span> {s.buffer}/{s.load}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-faint">Pills show buffer / lectures that day for each subject.</p>
            </Window>
          ) : t === "index" ? (
            <Window id="ranked" title="Safest lectures to skip" icon={<Art name="star" h={22} />}>
              <p className="mb-3 text-sm text-ink-soft">Every lecture in the next 5 class days, ranked by how much buffer its subject would still have after you skip it.</p>
              <ol className="space-y-1.5">
                {ranked.map((r, i) => (
                  <li key={r.lecture.key} className="glass-inset flex flex-wrap items-center gap-3 p-2.5">
                    <span
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${r.safe ? "bg-gradient-to-b from-[#7fe36a] to-[#12922a]" : "bg-gradient-to-b from-[#ffb48a] to-[#e0502e]"} shadow-[inset_0_1px_0_rgb(255_255_255/0.7)]`}
                    >
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{r.subject}</p>
                      <p className="text-xs text-ink-soft tabular-nums">
                        {fmtDate(r.lecture.date)} · {r.lecture.slot.startTime}
                        {r.lecture.slot.lectureWeight > 1 ? ` · ×${r.lecture.slot.lectureWeight}` : ""}
                      </p>
                    </div>
                    <div className="text-right text-xs leading-tight tabular-nums">
                      <p className={`font-bold ${r.safe ? "text-[#12922a]" : "text-[#c8411f]"}`}>{r.safe ? `${r.margin} spare after` : "Not safe"}</p>
                      <p className="text-ink-soft">→ {fmtPct(r.pctIfSkipped)}</p>
                    </div>
                    <GelButton size="sm" tone={r.safe ? "emerald" : "silver"} onClick={() => askLecture(r)}>
                      Bunk…
                    </GelButton>
                  </li>
                ))}
              </ol>
            </Window>
          ) : (
            <Simulator tomorrow={tomorrow} />
          )
        }
      </HelpTopicsFrame>

      <PurrrDialog open={ask !== null} question={ask?.question} detail={ask?.detail} onClose={() => setAsk(null)} onYes={() => confirm(false)} onYesIDo={() => confirm(true)} />
    </>
  );
}

const CHOICES: { v: SimChoice; label: string; tone: string }[] = [
  { v: "attend", label: "Attend", tone: "emerald" },
  { v: "skip", label: "Skip", tone: "coral" },
  { v: "cancelled", label: "Cancelled", tone: "silver" },
];

function Simulator({ tomorrow }: { tomorrow: Date }) {
  const { state } = useStore();
  const sim = useSim();
  const { choices, setChoices } = sim;
  const target = state.settings.target;
  const classDays = sim.weeks * (state.settings.saturdayIsWorking ? 6 : 5);

  const lectures = useMemo(() => upcomingLectures(state, tomorrow, classDays), [state, tomorrow, classDays]);
  const proj = useMemo(() => simulate(state, lectures, choices), [state, lectures, choices]);
  const byDate = useMemo(() => {
    const m = new Map<string, typeof lectures>();
    for (const l of lectures) m.set(l.date, [...(m.get(l.date) ?? []), l]);
    return [...m];
  }, [lectures]);

  const setAll = (keys: string[], c: SimChoice) => setChoices((s) => ({ ...s, ...Object.fromEntries(keys.map((k) => [k, c])) }));
  const skipped = lectures.filter((l) => choices[l.key] === "skip").length;

  return (
    <Window
      id="sim"
      title="What-if simulator"
      icon={<Art name="wmp-play" h={22} className="rounded-full" />}
      actions={
        <span className="lcd glass-inset px-2 py-1 text-[1.1rem]">
          {sim.playing ? "▶ " : ""}WEEK {sim.weeks} / {MAX_WEEKS}
        </span>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm text-ink-soft">
              Covers the next {sim.weeks} week{sim.weeks === 1 ? "" : "s"} of classes. Step weeks with the media player in the taskbar (⏮ ▶ ■ ⏭).
            </p>
            <GelButton size="sm" tone="silver" onClick={() => setChoices(() => ({}))}>
              Reset
            </GelButton>
            <GelButton size="sm" tone="coral" onClick={() => setAll(lectures.map((l) => l.key), "skip")}>
              Skip all
            </GelButton>
          </div>
          <ol className="aero-scroll max-h-[620px] space-y-3 overflow-y-auto pr-1">
            {byDate.map(([date, list]) => (
              <li key={date} className="glass-inset p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                  <h3 className="text-sm font-bold">{fmtDate(date, { weekday: "long", day: "numeric", month: "short" })}</h3>
                  <div className="flex gap-1">
                    <button type="button" className="text-xs font-semibold text-[#0784bd] hover:underline" onClick={() => setAll(list.map((l) => l.key), "attend")}>
                      attend day
                    </button>
                    <span className="text-xs text-ink-faint">·</span>
                    <button type="button" className="text-xs font-semibold text-[#c8411f] hover:underline" onClick={() => setAll(list.map((l) => l.key), "skip")}>
                      skip day
                    </button>
                  </div>
                </div>
                <ul className="space-y-1">
                  {list.map((l) => {
                    const c = choices[l.key] ?? "attend";
                    return (
                      <li key={l.key} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md px-1 py-1">
                        <span className="w-[44px] text-xs text-ink-soft tabular-nums">{l.slot.startTime}</span>
                        <span className={`min-w-0 flex-1 text-sm font-semibold break-words ${c === "cancelled" ? "text-ink-faint line-through" : ""}`}>
                          {l.slot.subject}
                          {l.slot.lectureWeight > 1 && <span className="ml-1 text-xs font-normal text-ink-soft">×{l.slot.lectureWeight}</span>}
                        </span>
                        <div className="seg" role="group" aria-label={`${l.slot.subject} on ${fmtDate(date)}`}>
                          {CHOICES.map((o) => (
                            <button key={o.v} type="button" data-tone={o.tone} aria-pressed={c === o.v} onClick={() => setChoices((s) => ({ ...s, [l.key]: o.v }))}>
                              {o.label}
                            </button>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start" aria-live="polite">
          <div className="glass-inset flex flex-col items-center gap-2 p-4">
            <LiquidOrb value={proj.overall.after} health={proj.overall.health} size={150} label={`Projected overall ${fmtPct(proj.overall.after)}`}>
              <span className="text-3xl font-bold text-white tabular-nums [text-shadow:0_2px_4px_rgb(0_50_100/0.55)]">{fmtPct(proj.overall.after)}</span>
              <span className="text-[0.7rem] font-semibold text-white/95 [text-shadow:0_1px_2px_rgb(0_50_100/0.6)]">projected</span>
            </LiquidOrb>
            <p className="text-center text-sm text-ink-soft">
              now {fmtPct(proj.overall.before)} · {skipped} skipped · <HealthPill health={proj.overall.health} />
            </p>
          </div>
          <ul className="mt-3 space-y-2">
            {proj.subjects.map((s) => {
              const delta = s.after - s.before;
              return (
                <li key={s.name} className="glass-inset p-2.5">
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate font-semibold">{s.name}</span>
                    <span className="shrink-0 font-bold tabular-nums">
                      {fmtPct(s.after)}{" "}
                      <span className={`text-xs ${delta < -0.05 ? "text-[#c8411f]" : delta > 0.05 ? "text-[#12922a]" : "text-ink-faint"}`}>
                        {delta > 0.05 ? "+" : ""}
                        {Math.abs(delta) < 0.05 ? "±0" : delta.toFixed(1)}
                      </span>
                    </span>
                  </div>
                  <LiquidTube value={s.after} target={target} health={health(s.attended, s.total, target)} label={`${s.name} projected ${fmtPct(s.after)}`} />
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </Window>
  );
}
