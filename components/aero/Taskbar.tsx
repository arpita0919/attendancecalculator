"use client";

import { useEffect, useState } from "react";
import { fmtPct, overallStats } from "@/lib/attendance";
import type { ArtName } from "@/lib/assets";
import { MAX_WEEKS, useSim } from "@/lib/sim";
import { useStore } from "@/lib/store";
import type { ViewId } from "@/lib/types";
import { Art } from "./Art";
import { ThemeToggle } from "./ThemeToggle";
import { WmpController } from "./WmpController";

export const NAV: { id: ViewId; label: string; short: string; art: ArtName }[] = [
  { id: "dashboard", label: "Dashboard", short: "Home", art: "computer" },
  { id: "upload", label: "Upload & Sync", short: "Sync", art: "cd-music-note" },
  { id: "timetable", label: "Timetable", short: "Week", art: "notepad" },
  { id: "recovery", label: "Recovery Plan", short: "Recover", art: "clover" },
  { id: "skip", label: "Skip Advisor", short: "Skips", art: "star" },
];

function Clock() {
  // The app renders client-only, so reading the clock in the initializer is safe.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="hidden text-right leading-tight xl:block">
      <div className="text-sm font-semibold tabular-nums">{now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</div>
      <div className="text-[0.7rem] text-ink-soft">{now.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</div>
    </div>
  );
}

export function Taskbar({ view, onNavigate }: { view: ViewId; onNavigate: (v: ViewId) => void }) {
  const { state } = useStore();
  const sim = useSim();
  const o = overallStats(state);
  const hasData = state.subjects.length > 0;
  // Stepping weeks only means something on the simulator, so take the student there.
  const toSimulator = () => view !== "skip" && onNavigate("skip");

  const readout = (
    <div className="lcd text-center text-[1.05rem] leading-[0.95] text-ink">
      <div>
        TGT <b className="text-[#0b6b17]">{state.settings.target}%</b>
      </div>
      <div className="text-ink-soft">
        WK {sim.weeks}/{MAX_WEEKS}
      </div>
    </div>
  );

  return (
    <nav aria-label="Main" className="taskbar fixed inset-x-0 bottom-0 z-40 flex h-[var(--taskbar-h)] flex-col-reverse px-2 sm:flex-row sm:items-center sm:gap-2 sm:px-3" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
        <button type="button" onClick={() => onNavigate("dashboard")} className="hidden shrink-0 rounded-full transition-[filter] hover:drop-shadow-[0_0_10px_rgb(140_230_255/0.95)] sm:block" aria-label="Start — Dashboard">
          <Art name="earth-globe" h={52} />
        </button>

        <ul className="flex min-w-0 flex-1 items-center justify-around gap-0.5 sm:justify-start sm:gap-1">
          {NAV.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className="task-btn max-sm:h-[56px] max-sm:flex-col max-sm:justify-center max-sm:gap-0.5 max-sm:px-2 max-sm:text-[0.65rem] max-sm:leading-none"
                aria-current={view === n.id ? "page" : undefined}
                onClick={() => onNavigate(n.id)}
                title={n.label}
                aria-label={n.label}
              >
                <Art name={n.art} h={30} className="h-[30px] w-auto max-w-[36px] object-contain" />
                <span className="hidden 2xl:inline">{n.label}</span>
                <span className="hidden max-sm:block xl:inline 2xl:hidden">{n.short}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Media player: target slider + simulator week transport */}
      <div className="flex shrink-0 items-center justify-center gap-2 pt-1.5 sm:pt-0">
        <WmpController height={58} onTransport={toSimulator} />
        <div className="glass-inset flex items-center gap-2 px-2 py-1 md:hidden">
          {readout}
          <ThemeToggle />
        </div>
      </div>

      <div className="glass-inset hidden shrink-0 items-center gap-3 px-3 py-1.5 md:flex">
        {readout}
        {hasData && (
          <div className="text-right leading-tight">
            <div className={`text-sm font-bold tabular-nums ${o.health === "below" ? "text-[#c8411f]" : o.health === "safe" ? "text-[#12922a]" : "text-[#0784bd]"}`}>{fmtPct(o.pct)}</div>
            <div className="text-[0.7rem] text-ink-soft">overall</div>
          </div>
        )}
        <Clock />
        <ThemeToggle />
      </div>
    </nav>
  );
}
