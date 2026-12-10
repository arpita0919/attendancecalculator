"use client";

import { useId } from "react";
import type { Health } from "@/lib/attendance";

const LIQUID: Record<Health, [string, string, string]> = {
  safe: ["#b9ff8a", "#3fcf4a", "#12922a"],
  ontrack: ["#a8f3ff", "#27bfe8", "#0784bd"],
  below: ["#ffd2a1", "#ff8a5c", "#e0502e"],
};

interface TubeProps {
  value: number; // 0–100
  target: number; // 0–100
  health: Health;
  label: string;
  className?: string;
}

/** Horizontal liquid-filled glass tube with a target line. */
export function LiquidTube({ value, target, health, label, className = "" }: TubeProps) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`tube ${className}`}
      data-health={health}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 10) / 10}
    >
      <div className="tube-liquid" style={{ width: `${Math.max(v, v > 0 ? 4 : 0)}%` }} />
      <div className="tube-target" style={{ left: `${target}%` }} title={`Target ${target}%`} />
    </div>
  );
}

interface OrbProps {
  value: number;
  health: Health;
  size?: number;
  label: string;
  children?: React.ReactNode;
}

/** A glass sphere filled with animated liquid — the overall attendance gauge. */
export function LiquidOrb({ value, health, size = 200, label, children }: OrbProps) {
  const id = useId().replace(/:/g, "");
  const v = Math.max(0, Math.min(100, value));
  const [c1, c2, c3] = LIQUID[health];
  // liquid surface y in a 200×200 box (top = 100%)
  const y = 196 - (v / 100) * 192;
  const wave = (amp: number) =>
    `M0 ${y} q 25 ${-amp} 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 V 220 H 0 Z`;

  return (
    <div className="relative" style={{ width: size, height: size }} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 10) / 10}>
      <svg viewBox="0 0 200 200" width={size} height={size} className="drop-shadow-[0_12px_18px_rgba(0,50,110,0.35)]">
        <defs>
          <clipPath id={`clip-${id}`}>
            <circle cx="100" cy="100" r="94" />
          </clipPath>
          <radialGradient id={`glass-${id}`} cx="0.5" cy="0.35" r="0.75">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
            <stop offset="0.7" stopColor="#d8f1ff" stopOpacity="0.35" />
            <stop offset="1" stopColor="#7cc6ee" stopOpacity="0.55" />
          </radialGradient>
          <linearGradient id={`liq-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={c1} />
            <stop offset="0.45" stopColor={c2} />
            <stop offset="1" stopColor={c3} />
          </linearGradient>
          <linearGradient id={`gloss-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        <circle cx="100" cy="100" r="94" fill={`url(#glass-${id})`} />
        <g clipPath={`url(#clip-${id})`}>
          <g style={{ transition: "transform 900ms cubic-bezier(.22,1,.36,1)" }}>
            <path className="orb-wave slow" d={wave(7)} fill={c2} opacity="0.45" />
            <path className="orb-wave" d={wave(5)} fill={`url(#liq-${id})`} />
          </g>
          {/* rising bubbles inside the liquid */}
          {v > 8 &&
            [40, 82, 128, 156].map((cx, i) => (
              <circle key={i} cx={cx} cy={Math.max(y + 14, 186 - i * 9)} r={2 + (i % 2)} fill="#fff" opacity="0.6" />
            ))}
        </g>
        <circle cx="100" cy="100" r="94" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="2" />
        <circle cx="100" cy="100" r="97" fill="none" stroke="#0a5a90" strokeOpacity="0.35" strokeWidth="2" />
        <ellipse cx="100" cy="52" rx="62" ry="34" fill={`url(#gloss-${id})`} />
        <ellipse cx="140" cy="160" rx="18" ry="8" fill="#fff" opacity="0.25" transform="rotate(-35 140 160)" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
