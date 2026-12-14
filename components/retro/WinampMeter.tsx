"use client";

import type { CSSProperties, ReactNode } from "react";
import { fmtPct, type Health } from "@/lib/attendance";
import { Art } from "../aero/Art";
import { W98Glyph, type W98GlyphName } from "./W98Glyph";

// Geometry of the classic Winamp window in source pixels (359 × 134), converted to % boxes.
const W = 359;
const H = 134;
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
  position: "absolute",
  left: `${(x / W) * 100}%`,
  top: `${(y / H) * 100}%`,
  width: `${(w / W) * 100}%`,
  height: `${(h / H) * 100}%`,
});
const u = (n: number) => `calc(${n} * 100cqw / ${W})`;

const BAR_COLOR: Record<Health, string> = { safe: "#2fbf3a", ontrack: "#1fa6dc", below: "#ff7a45" };

interface WinampMeterProps {
  pct: number;
  target: number;
  health: Health;
  attended: number;
  total: number;
  streak: number;
  best: number;
  marquee: string;
  bars: { name: string; pct: number; health: Health }[];
  onButton: (b: "prev" | "next" | "play" | "pause" | "eject" | "playlist") => void;
}

/** The metallic Winamp player as the overall attendance meter. */
export function WinampMeter({ pct, target, health, attended, total, streak, best, marquee, bars, onButton }: WinampMeterProps) {
  const seekX = 19 + (Math.min(100, Math.max(0, pct)) / 100) * (328 - 38);
  const targetX = 19 + (target / 100) * 328;
  const hot = (label: string, b: Parameters<typeof onButton>[0], x: number, y: number, w: number, h: number, face: W98GlyphName | "PL") => (
    <button type="button" onClick={() => onButton(b)} aria-label={label} title={label} className="wa-btn" style={{ ...box(x, y, w, h), fontSize: u(7) }}>
      {face === "PL" ? <span>PL</span> : <W98Glyph name={face} className="h-[62%] w-auto" />}
    </button>
  );
  // Parts of the player that never did anything here; drawn, but not offered as controls.
  const still = (x: number, y: number, w: number, h: number, face: ReactNode, className = "wa-btn") => (
    <span aria-hidden className={className} style={{ ...box(x, y, w, h), fontSize: u(7) }}>
      {face}
    </span>
  );

  return (
    <div className="relative w-full [container-type:inline-size]" style={{ aspectRatio: `${W} / ${H}` }} role="group" aria-label={`Overall attendance ${fmtPct(pct)}, ${attended} of ${total} lectures`}>
      <div className="wa-face absolute inset-0 drop-shadow-[0_10px_20px_rgb(0_30_80/0.45)]" />
      <Art name="winamp-visual" w={246} className="wa-screen h-full w-full" style={box(11, 15, 123, 56)} />
      <div aria-hidden style={box(141, 12, 211, 21)} className="wa-well" />
      <div aria-hidden style={box(141, 35, 57, 16)} className="wa-well" />
      <div aria-hidden style={box(201, 35, 69, 16)} className="wa-well" />
      <div aria-hidden style={box(274, 35, 78, 16)} className="wa-well !bg-[#9f9ea3]" />

      {/* icy visualiser: overall % + one bar per subject */}
      <div style={box(11, 15, 123, 56)} className="overflow-hidden">
        <div className="absolute inset-x-0 bottom-0 flex h-[46%] items-end gap-[3%] px-[4%] opacity-80">
          {bars.map((b) => (
            <span key={b.name} title={`${b.name}: ${fmtPct(b.pct)}`} className="flex-1 rounded-t-[1px]" style={{ height: `${Math.max(6, b.pct)}%`, background: `linear-gradient(180deg, #fff, ${BAR_COLOR[b.health]})` }} />
          ))}
        </div>
        <div className="relative flex h-full flex-col items-center justify-start pt-[3%]">
          <span className="lcd font-bold text-[#062a63] [text-shadow:0_0_6px_#fff,0_0_2px_#fff] dark:text-[#d8efff] dark:[text-shadow:0_0_6px_rgb(60_160_255/0.85),0_0_2px_rgb(60_160_255/0.6)]" style={{ fontSize: u(25) }}>
            {fmtPct(pct)}
          </span>
          <span className="lcd text-[#0b3f86] [text-shadow:0_0_4px_#fff] dark:text-[#b9dcff] dark:[text-shadow:0_0_4px_rgb(60_160_255/0.8)]" style={{ fontSize: u(8) }}>
            OVERALL · {attended}/{total}
          </span>
        </div>
      </div>

      {/* scrolling title LCD */}
      <div style={box(145, 15, 206, 13)} className="lcd flex items-center overflow-hidden text-[#141414]">
        <span className="marquee" style={{ fontSize: u(10) }}>
          {marquee}&nbsp;&nbsp;★&nbsp;&nbsp;{marquee}&nbsp;&nbsp;★&nbsp;&nbsp;
        </span>
      </div>

      {/* readouts where kbps / kHz / mono-stereo were */}
      <div style={{ ...box(144, 37, 53, 13), fontSize: u(9.5) }} className="lcd flex items-center justify-center text-[#141414]">
        {streak} STREAK
      </div>
      <div style={{ ...box(204, 37, 67, 13), fontSize: u(9.5) }} className="lcd flex items-center justify-center text-[#141414]">
        BEST {best} · TGT {target}%
      </div>
      <div style={{ ...box(279, 37, 74, 13), fontSize: u(9.5) }} className="lcd flex items-center justify-center gap-[8%]">
        <span className={health === "below" ? "text-[#a3200a]" : "text-black/25"}>BELOW</span>
        <span className={health !== "below" ? "text-[#0b6b17]" : "text-black/25"}>SAFE</span>
      </div>

      {/* volume and balance sliders */}
      <div aria-hidden style={box(139, 59, 86, 14)} className="wa-well" />
      <div aria-hidden style={{ ...box(141, 61, 66, 10), background: "linear-gradient(180deg, #a4c8e6, #77a8d0)" }} />
      {still(207, 60, 16, 12, null)}
      <div aria-hidden style={box(231, 59, 51, 14)} className="wa-well" />
      {still(249, 60, 15, 12, null)}
      {still(290, 58, 27, 16, <span>EQ</span>)}

      {/* seek bar = overall %, notch = target */}
      <div aria-hidden style={box(17, 77, 331, 13)} className="wa-well" />
      <span aria-hidden style={{ ...box(targetX - 0.6, 77, 1.2, 17), background: "#0a3558" }} />
      <span aria-hidden className="wa-btn transition-[left] duration-700 !bg-[linear-gradient(180deg,#d4e6f6,#a9cbe9)]" style={box(seekX, 79, 38, 11)} />

      {hot("Previous screen", "prev", 19, 100, 28, 23, "prev")}
      {hot("Play — open the Recovery Plan", "play", 49, 100, 27, 23, "play")}
      {hot("Pause — open the Skip Advisor", "pause", 79, 100, 27, 23, "pause")}
      {still(110, 100, 27, 23, <W98Glyph name="stop" className="h-[62%] w-auto" />)}
      {hot("Next screen", "next", 140, 100, 26, 23, "next")}
      {hot("Eject — upload new screenshots", "eject", 179, 100, 27, 23, "eject")}
      {still(216, 100, 58, 22, <span>Shuffle</span>, "wa-btn w98-off")}
      {still(276, 100, 37, 22, <span>Rep</span>, "wa-btn w98-off")}
      {hot("Playlist — open the Timetable", "playlist", 319, 60, 28, 15, "PL")}
      <Art name="winamp-apple" w={44} className="h-full w-full" style={box(330, 106, 22, 21)} />
    </div>
  );
}
