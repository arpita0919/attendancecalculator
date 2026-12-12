"use client";

import type { ColourGroup } from "@/lib/colourGrid";
import { toHex } from "@/lib/gridColour";
import { GelButton } from "../aero/GelButton";

export interface ColourChoice {
  subject: string;
  perCell: boolean;
  confirmed: boolean;
}

interface ColourMappingProps {
  groups: ColourGroup[];
  examples: Record<number, string>;
  knownSubjects: string[];
  choices: Record<number, ColourChoice>;
  onChange: (id: number, patch: Partial<ColourChoice>) => void;
}

/** "Which subject is this colour?" — one answer per colour fills every cell of that colour. */
export function ColourMapping({ groups, examples, knownSubjects, choices, onChange }: ColourMappingProps) {
  const options = [...new Set([...knownSubjects, ...groups.flatMap((g) => g.reads)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-soft">
        Your timetable is colour-coded, so each colour is one subject. Check what the scanner read for each colour and press <strong className="text-ink">OK</strong> — every cell of that
        colour is then filled in for you. Leave the name empty for colours that aren’t classes (library, sports…).
      </p>
      <datalist id="colour-subjects">
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      <ul className="glass-inset divide-y divide-sky-200/70">
        {groups.map((g) => {
          const c = choices[g.id];
          const unsure = !g.confident && !c.confirmed;
          return (
            <li key={g.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 ${c.confirmed ? "" : unsure ? "bg-[#fff4cc]/70" : "bg-white/40"}`}>
              <span
                className="inline-block h-9 w-9 shrink-0 rounded-md border border-black/15 shadow-[inset_0_1px_0_rgb(255_255_255/0.7)]"
                style={{ background: g.colour ? toHex(g.colour) : "repeating-linear-gradient(45deg,#fff 0 4px,#eef3f8 4px 8px)" }}
                title={g.colour ? toHex(g.colour) : "No colour — grouped by its text"}
                aria-hidden
              />
              {examples[g.id] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={examples[g.id]} alt="" className="h-9 w-auto max-w-[110px] shrink-0 rounded border border-white object-contain shadow-sm" />
              )}
              <div className="min-w-[12rem] flex-1">
                <label className="sr-only" htmlFor={`colour-${g.id}`}>
                  Subject for {g.colour ? `colour ${toHex(g.colour)}` : `cells reading ${g.reads[0]}`}
                </label>
                <input
                  id={`colour-${g.id}`}
                  className={`aero-input w-full ${unsure ? "!border-[#e0a400]" : ""}`}
                  list="colour-subjects"
                  value={c.subject}
                  placeholder="Not a class"
                  onChange={(e) => onChange(g.id, { subject: e.target.value, confirmed: true })}
                />
                <p className="mt-0.5 text-[0.72rem] text-ink-soft">
                  {g.count} {g.count === 1 ? "cell" : "cells"}
                  {g.reads.length > 0 && <> · scanner read: {g.reads.slice(0, 3).map((r) => `“${r}”`).join(", ")}</>}
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-ink-soft" title="Use each cell's own text instead of one name for the whole colour">
                <input type="checkbox" className="h-3.5 w-3.5 accent-[#27bfe8]" checked={c.perCell} onChange={(e) => onChange(g.id, { perCell: e.target.checked, confirmed: true })} />
                Different subjects share this colour
              </label>
              {c.confirmed ? (
                <button type="button" className="text-xs font-semibold text-[#2d8a1c]" onClick={() => onChange(g.id, { confirmed: false })} aria-label={`Undo OK for ${c.subject || "this colour"}`}>
                  ✓ OK
                </button>
              ) : (
                <GelButton size="sm" tone="emerald" onClick={() => onChange(g.id, { confirmed: true })} aria-label={`Confirm ${c.subject || "not a class"} for this colour`}>
                  OK
                </GelButton>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
