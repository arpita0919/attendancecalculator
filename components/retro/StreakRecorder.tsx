"use client";

import type { CSSProperties } from "react";
import { streakBadges, type Streak } from "@/lib/streak";
import { Art } from "../aero/Art";

const W = 181;
const H = 100;
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
  position: "absolute",
  left: `${(x / W) * 100}%`,
  top: `${(y / H) * 100}%`,
  width: `${(w / W) * 100}%`,
  height: `${(h / H) * 100}%`,
});
const u = (n: number) => `calc(${n} * 100cqw / ${W})`;

/** The Win9x Sound Recorder as the attendance-streak panel; the waveform is your recent Present/Absent marks. */
export function StreakRecorder({ streak }: { streak: Streak }) {
  const hist = streak.history.slice(-24);
  const pts = hist.length
    ? hist.map((v, i) => `${(i / Math.max(1, hist.length - 1)) * 100},${v ? 18 : 82}`).join(" ")
    : "0,50 100,50";
  const ratio = streak.best ? streak.current / streak.best : 0;
  const badges = streakBadges(streak);

  return (
    <div>
      <div className="relative w-full [container-type:inline-size]" style={{ aspectRatio: `${W} / ${H}` }} role="group" aria-label={`Current streak ${streak.current} lectures, best ${streak.best}`}>
        <Art name="sound-recorder-blank" w={362} className="absolute inset-0 h-full w-full drop-shadow-[0_10px_20px_rgb(0_30_80/0.45)]" />
        <div style={{ ...box(14, 2, 126, 10), fontSize: u(6.5) }} className="flex items-center font-[Tahoma,Verdana,sans-serif] font-bold text-white">
          Streak - Sound Recorder
        </div>
        <div style={{ ...box(7, 31, 38, 23), fontSize: u(6.5) }} className="flex flex-col items-center justify-center font-[Tahoma,Verdana,sans-serif] leading-tight text-black">
          <span>Streak:</span>
          <span className="tabular-nums">{streak.current} lec.</span>
        </div>
        <svg style={box(53, 31, 75, 23)} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polyline points={pts} fill="none" stroke="#5dff5d" strokeWidth="4" vectorEffect="non-scaling-stroke" style={{ filter: "drop-shadow(0 0 2px #2f2)" }} />
        </svg>
        <div style={{ ...box(136, 31, 38, 23), fontSize: u(6.5) }} className="flex flex-col items-center justify-center font-[Tahoma,Verdana,sans-serif] leading-tight text-black">
          <span>Best:</span>
          <span className="tabular-nums">{streak.best} lec.</span>
        </div>
        <Art name="sound-thumb" w={20} className="transition-[left] duration-500" style={box(12 + ratio * 146, 59, 10, 16)} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="Streak badges">
        {(["star", "ramune"] as const).map((art) => {
          const earned = badges.find((b) => b.art === art);
          const label = earned?.label ?? (art === "star" ? "Gold star — reach a 5-lecture streak" : "Ramune break — reach a 10-lecture streak");
          return (
            <span key={art} title={label} className={`glass-inset flex items-center gap-1.5 px-2 py-1 text-xs font-semibold ${earned ? "" : "opacity-55 grayscale"}`}>
              <Art name={art} h={26} className="h-[26px] w-auto" alt={label} />
              {art === "star" ? "5 streak" : "10 streak"}
            </span>
          );
        })}
      </div>
    </div>
  );
}
