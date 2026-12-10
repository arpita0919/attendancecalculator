"use client";

import { MAX_WEEKS, useSim } from "@/lib/sim";
import { useStore } from "@/lib/store";
import type { ArtName } from "@/lib/assets";
import { Art } from "./Art";

// Geometry of the sliced WMP 11 bar (source pixels, 319 × 99).
const BAR_W = 319;
const BAR_H = 99;
const TRACK = { left: 27, top: 9, width: 255, height: 27 };
const THUMB = { w: 52, h: 27 };
const BUTTONS: { art: ArtName; x: number; y: number; w: number; h: number; action: "play" | "stop" | "prev" | "rewind" | "next"; label: string }[] = [
  { art: "wmp-play", x: 41, y: 44, w: 53, h: 54, action: "play", label: "Play — step through the simulator weeks" },
  { art: "wmp-stop", x: 103, y: 52, w: 42, h: 43, action: "stop", label: "Stop — back to week 1" },
  { art: "wmp-prev", x: 178, y: 52, w: 41, h: 43, action: "prev", label: "Previous simulator week" },
  { art: "wmp-rewind", x: 228, y: 52, w: 41, h: 43, action: "rewind", label: "Rewind simulator to week 1" },
  { art: "wmp-next", x: 278, y: 52, w: 39, h: 43, action: "next", label: "Next simulator week" },
];

/**
 * The glossy WMP 11 playback bar: the green scrubber pill is the live target slider,
 * the transport buttons step the What-if simulator week by week.
 */
export function WmpController({ height = 62, onTransport }: { height?: number; onTransport?: () => void }) {
  const { state, setTarget } = useStore();
  const sim = useSim();
  const s = height / BAR_H;
  const target = state.settings.target;
  const px = (n: number) => `${n * s}px`;

  return (
    <div className="relative shrink-0 overflow-hidden rounded-[6px] shadow-[0_0_0_1px_rgb(255_255_255/0.7),0_2px_8px_rgb(0_40_90/0.35)]" style={{ width: px(BAR_W), height: px(BAR_H) }}>
      <Art name="wmp-bar" w={Math.round(BAR_W * s)} className="absolute inset-0 h-full w-full" />
      <input
        type="range"
        min={50}
        max={99}
        step={1}
        value={Math.min(99, Math.max(50, target))}
        onChange={(e) => setTarget(Number(e.target.value))}
        className="wmp-range absolute"
        style={{ left: px(TRACK.left), top: px(TRACK.top), width: px(TRACK.width), height: px(TRACK.height), ["--thumb-w" as string]: px(THUMB.w), ["--thumb-h" as string]: px(THUMB.h) }}
        aria-label="Target attendance percentage"
        aria-valuetext={`${target} percent target`}
        title={`Target ${target}%`}
      />
      {BUTTONS.map((b) => (
        <button
          key={b.action}
          type="button"
          className="wmp-btn"
          style={{ left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h) }}
          aria-label={b.action === "play" && sim.playing ? "Pause week stepping" : b.label}
          aria-pressed={b.action === "play" ? sim.playing : undefined}
          title={b.action === "play" && sim.playing ? "Pause" : b.label}
          disabled={(b.action === "prev" && sim.weeks <= 1) || (b.action === "next" && sim.weeks >= MAX_WEEKS)}
          onClick={() => {
            sim[b.action]();
            onTransport?.();
          }}
        >
          <Art name={b.art} w={Math.round(b.w * s)} />
        </button>
      ))}
    </div>
  );
}
