"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { timeToMinutes } from "@/lib/attendance";
import { prepareForOcr } from "@/lib/image";
import { applyColourMapping, type ColourGridScan } from "@/lib/colourGrid";
import { OcrCancelled, type OcrProgress } from "@/lib/ocr";
import { draftToSlots, validateDraft, type DraftCell, type DraftPeriod, type DraftRow } from "@/lib/timetableOcr";
import { scanTimetable, type TimetableScanJob } from "@/lib/timetableScan";
import { DAYS, type DayName, type TimetableSlot } from "@/lib/types";
import { Art } from "../aero/Art";
import { GelButton } from "../aero/GelButton";
import { InlineGlyph } from "../aero/Icons";
import { Modal } from "../aero/Modal";
import { ColourMapping, type ColourChoice } from "./ColourMapping";

/** A finished scan handed in by the upload card: a colour grid (name each colour first) or a word-based draft. */
export type ScannedTimetable =
  | { kind: "words"; periods: DraftPeriod[]; rows: DraftRow[]; preview: string; text: string }
  | { kind: "grid"; scan: ColourGridScan; examples: Record<number, string>; preview: string };

interface ScanTimetableProps {
  /** Already scanned (by the upload card): open straight on the review grid. */
  initial?: ScannedTimetable;
  knownSubjects: string[];
  existingClassCount: number;
  saturdayIsWorking: boolean;
  onClose: () => void;
  /** User gave up on the photo: open the normal hand-entry editor. */
  onManual: () => void;
  onSave: (slots: Omit<TimetableSlot, "id">[]) => void;
}

type Phase =
  | { kind: "pick"; error: string | null }
  | { kind: "working"; preview: string; progress: OcrProgress }
  | { kind: "empty"; preview: string; seen: string }
  | { kind: "colours"; preview: string }
  | { kind: "review"; preview: string; text: string };

const initialChoices = (scan: ColourGridScan): Record<number, ColourChoice> => Object.fromEntries(scan.groups.map((g) => [g.id, { subject: g.guess, perCell: false, confirmed: false }]));

const EMPTY_CELL: DraftCell = { subject: "", raw: "", flag: "ok", reason: null };

/** The "Scan from photo" window: pick → on-device OCR → editable day × period grid → save. */
export function ScanTimetable({ initial, knownSubjects, existingClassCount, saturdayIsWorking, onClose, onManual, onSave }: ScanTimetableProps) {
  const [phase, setPhase] = useState<Phase>(
    !initial ? { kind: "pick", error: null } : initial.kind === "grid" ? { kind: "colours", preview: initial.preview } : { kind: "review", preview: initial.preview, text: initial.text },
  );
  const [periods, setPeriods] = useState<DraftPeriod[]>(initial?.kind === "words" ? initial.periods : []);
  const [rows, setRows] = useState<DraftRow[]>(initial?.kind === "words" ? initial.rows : []);
  const [grid, setGrid] = useState<{ scan: ColourGridScan; examples: Record<number, string> } | null>(initial?.kind === "grid" ? { scan: initial.scan, examples: initial.examples } : null);
  const [choices, setChoices] = useState<Record<number, ColourChoice>>(initial?.kind === "grid" ? initialChoices(initial.scan) : {});
  const job = useRef<TimetableScanJob | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  // Stop the worker if the window closes mid-scan.
  useEffect(() => () => job.current?.cancel(), []);

  const scan = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/") && file.type !== "") {
      setPhase({ kind: "pick", error: "That isn’t an image. Choose a photo or screenshot of your timetable." });
      return;
    }
    let prepared;
    try {
      prepared = await prepareForOcr(file);
    } catch (e) {
      setPhase({ kind: "pick", error: e instanceof Error ? e.message : "Couldn’t open that image." });
      return;
    }
    const { canvas, previewUrl } = prepared;
    setPhase({ kind: "working", preview: previewUrl, progress: { value: 0, label: "Preparing photo…" } });
    const j = scanTimetable(prepared, knownSubjects, (progress) => setPhase((p) => (p.kind === "working" ? { ...p, progress } : p)));
    job.current = j;
    try {
      const result = await j.promise;
      if (result.kind === "grid") {
        setGrid({ scan: result.scan, examples: result.examples });
        setChoices(initialChoices(result.scan));
        setPhase({ kind: "colours", preview: previewUrl });
        return;
      }
      if (result.draft.nearlyEmpty) {
        setPhase({ kind: "empty", preview: previewUrl, seen: canvas.toDataURL("image/png") });
        return;
      }
      setGrid(null);
      setPeriods(result.draft.periods);
      setRows(result.draft.rows);
      setPhase({ kind: "review", preview: previewUrl, text: result.text });
    } catch (e) {
      if (e instanceof OcrCancelled) return;
      console.error("OCR failed", e);
      setPhase({ kind: "pick", error: "The scanner couldn’t start in this browser. Try again, or enter your timetable by hand." });
    } finally {
      if (job.current === j) job.current = null;
    }
  };

  const cancelScan = () => {
    job.current?.cancel();
    job.current = null;
    setPhase({ kind: "pick", error: null });
  };

  const fileInputs = (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void scan(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={uploadRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void scan(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </>
  );

  /* ───────── review state ───────── */
  const validation = useMemo(() => validateDraft({ periods, rows }), [periods, rows]);
  const filled = rows.reduce((n, r) => n + r.cells.filter((c) => c.subject.trim()).length, 0);
  const toCheck =
    rows.reduce((n, r) => n + r.cells.filter((c) => c.flag !== "ok").length + (r.dayGuessed ? 1 : 0), 0) + validation.periodWarnings.filter(Boolean).length;
  const subjectOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of [...knownSubjects, ...rows.flatMap((r) => r.cells.map((c) => c.subject))]) if (s.trim()) seen.set(s.trim().toLowerCase(), s.trim());
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [knownSubjects, rows]);
  const hasSaturday = rows.some((r) => r.day === "Sat" && r.cells.some((c) => c.subject.trim()));

  const editCell = (ri: number, pi: number, subject: string) =>
    setRows((rs) => rs.map((r, i) => (i !== ri ? r : { ...r, cells: r.cells.map((c, j) => (j !== pi ? c : { ...c, subject, flag: "ok", reason: null, alt: undefined })) })));
  const editPeriod = (pi: number, patch: Partial<DraftPeriod>) => setPeriods((ps) => ps.map((p, i) => (i === pi ? { ...p, ...patch } : p)));
  const addPeriod = () => {
    const last = periods[periods.length - 1];
    const start = last?.endTime || "";
    const end = start ? minutesToTime(timeToMinutes(start) + (last ? timeToMinutes(last.endTime) - timeToMinutes(last.startTime) || 60 : 60)) : "";
    setPeriods((ps) => [...ps, { startTime: start, endTime: end }]);
    setRows((rs) => rs.map((r) => ({ ...r, cells: [...r.cells, EMPTY_CELL] })));
  };
  const removePeriod = (pi: number) => {
    setPeriods((ps) => ps.filter((_, i) => i !== pi));
    setRows((rs) => rs.map((r) => ({ ...r, cells: r.cells.filter((_, i) => i !== pi) })));
  };
  const addRow = () => {
    const used = new Set(rows.map((r) => r.day));
    const day = DAYS.find((d) => !used.has(d) && d !== "Sun") ?? "Mon";
    setRows((rs) => [...rs, { day, dayGuessed: false, cells: periods.map(() => EMPTY_CELL) }].sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day)));
  };

  /* ───────── colour step ───────── */
  const groups = grid?.scan.groups ?? [];
  const confirmedCount = groups.filter((g) => choices[g.id]?.confirmed).length;
  const fillFromColours = () => {
    if (!grid) return;
    const d = applyColourMapping(grid.scan, choices);
    setPeriods(d.periods);
    setRows(d.rows);
    setPhase({ kind: "review", preview: phase.kind === "colours" ? phase.preview : "", text: "" });
  };

  const title = phase.kind === "review" ? "Check your scanned timetable" : phase.kind === "colours" ? "Which subject is this colour?" : "Scan timetable photo";

  return (
    <Modal
      open
      onClose={onClose}
      wide={phase.kind === "review" || phase.kind === "colours"}
      title={title}
      icon={<Art name="cd-disc" h={24} className={phase.kind === "working" ? "cd-spin" : ""} />}
      footer={
        phase.kind === "colours" ? (
          <>
            <span className="mr-auto text-sm font-semibold text-ink-soft">
              {confirmedCount} of {groups.length} colours confirmed
            </span>
            <GelButton tone="silver" onClick={() => setPhase({ kind: "pick", error: null })}>
              Scan another
            </GelButton>
            <GelButton tone="emerald" disabled={confirmedCount < groups.length} onClick={fillFromColours} icon={<InlineGlyph glyph="check" />}>
              Fill timetable
            </GelButton>
          </>
        ) : phase.kind === "review" ? (
          <>
            <span className="mr-auto text-sm">
              {validation.blocking ? (
                <span className="font-semibold text-[#c8411f]">Add times for the highlighted columns to save.</span>
              ) : toCheck > 0 ? (
                <span className="font-semibold text-[#9a6200]">
                  {toCheck} {toCheck === 1 ? "cell needs" : "cells need"} a look
                </span>
              ) : (
                <span className="text-ink-soft">Everything read cleanly.</span>
              )}
              {existingClassCount > 0 && <span className="block text-xs text-ink-soft">Saving replaces your current {existingClassCount} classes.</span>}
            </span>
            {grid ? (
              <GelButton tone="silver" onClick={() => setPhase({ kind: "colours", preview: phase.preview })}>
                Back to colours
              </GelButton>
            ) : (
              <GelButton tone="silver" onClick={() => setPhase({ kind: "pick", error: null })}>
                Scan another
              </GelButton>
            )}
            <GelButton tone="emerald" disabled={validation.blocking || filled === 0} onClick={() => onSave(draftToSlots({ periods, rows }))} icon={<InlineGlyph glyph="check" />}>
              Save timetable
            </GelButton>
          </>
        ) : undefined
      }
    >
      {fileInputs}

      {phase.kind === "pick" && (
        <div
          className="dropzone flex flex-col items-center gap-3 rounded-[var(--radius-card)] px-4 py-6 text-center"
          data-dragging={dragging}
          onDragEnter={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void scan(e.dataTransfer.files?.[0]);
          }}
        >
          <Art name="jewel-case" h={84} />
          <p className="max-w-sm text-sm text-ink-soft">
            Take a photo of your printed timetable or pick a screenshot. It’s read <strong className="text-ink">on this device</strong> — free, no account, and the image is never uploaded.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <GelButton tone="emerald" onClick={() => cameraRef.current?.click()} icon={<Art name="flip-phone" h={22} />}>
              Take photo
            </GelButton>
            <GelButton tone="silver" onClick={() => uploadRef.current?.click()} icon={<Art name="notepad" h={22} />}>
              Upload image
            </GelButton>
          </div>
          <p className="text-xs text-ink-faint">Or drop an image here. Tip: shoot straight on, in good light, with the whole table in frame.</p>
          {phase.error && (
            <p role="alert" className="rounded-lg border border-[#ffc9a8] bg-[#fff3ea]/90 p-2 text-xs font-semibold text-[#a83a18]">
              {phase.error}{" "}
              <button type="button" className="underline underline-offset-2" onClick={onManual}>
                Enter by hand
              </button>
            </p>
          )}
        </div>
      )}

      {phase.kind === "working" && (
        <div className="space-y-4" aria-live="polite">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={phase.preview} alt="Your timetable photo" className="mx-auto max-h-56 rounded-lg border border-white object-contain shadow-[0_4px_14px_rgb(0_50_100/0.25)]" />
          <div
            className="tube"
            role="progressbar"
            aria-label="Scanning progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(phase.progress.value * 100)}
            aria-valuetext={phase.progress.label}
          >
            <div className="tube-liquid" style={{ width: `${Math.max(4, phase.progress.value * 100)}%` }} />
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-semibold">{phase.progress.label}</span>
            <span className="tabular-nums text-ink-soft">{Math.round(phase.progress.value * 100)}%</span>
          </div>
          <div className="flex justify-end">
            <GelButton tone="silver" size="sm" onClick={cancelScan}>
              Cancel
            </GelButton>
          </div>
        </div>
      )}

      {phase.kind === "colours" && grid && (
        <ColourMapping
          groups={groups}
          examples={grid.examples}
          knownSubjects={knownSubjects}
          choices={choices}
          onChange={(id, patch) => setChoices((cs) => ({ ...cs, [id]: { ...cs[id], ...patch } }))}
        />
      )}

      {phase.kind === "empty" && (
        <div className="space-y-4 text-center">
          <div className="flex items-start gap-3 text-left">
            <Art name="purrr-cat" h={44} />
            <div>
              <p className="font-semibold">Hmm, I couldn’t make out a timetable in that photo.</p>
              <p className="mt-1 text-sm text-ink-soft">
                Try again holding the phone straight above the page, in brighter light, with the whole table filling the frame. A screenshot from your college portal works even better.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs text-ink-soft">
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={phase.preview} alt="Your photo" className="max-h-36 w-full rounded-lg border border-white object-contain" />
              <figcaption className="mt-1">Your photo</figcaption>
            </figure>
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={phase.seen} alt="What the scanner could see" className="max-h-36 w-full rounded-lg border border-white bg-white object-contain" />
              <figcaption className="mt-1">What the scanner saw</figcaption>
            </figure>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <GelButton tone="emerald" onClick={() => setPhase({ kind: "pick", error: null })}>
              Try another photo
            </GelButton>
            <GelButton tone="silver" onClick={onManual} icon={<Art name="notepad" h={20} />}>
              Enter by hand
            </GelButton>
          </div>
        </div>
      )}

      {phase.kind === "review" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-soft">
            <span>Nothing is saved until you press Save. Click any cell to fix it.</span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-[#e0a400] bg-[#fff4cc]" /> double-check
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-[#e0502e] bg-[#ffe6da]" /> couldn’t read
            </span>
          </div>

          <datalist id="scan-subjects">
            {subjectOptions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>

          <div className="glass-inset aero-scroll overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 bg-[#eef8ff] px-2 py-2 text-left text-xs font-semibold text-ink-soft">
                    Day
                  </th>
                  {periods.map((p, pi) => {
                    const err = validation.periodErrors[pi];
                    const warn = validation.periodWarnings[pi];
                    return (
                      <th key={pi} scope="col" className={`min-w-[9.5rem] px-1.5 py-2 align-top font-normal ${err ? "bg-[#ffe6da]/70" : warn ? "bg-[#fff4cc]/80" : ""}`}>
                        {p.label && <div className="mb-1 text-left text-xs font-bold text-ink-soft">Period {p.label}</div>}
                        <div className="flex items-center gap-1">
                          <input type="time" className="aero-input !min-h-[30px] w-full !px-1.5 text-xs" value={p.startTime} aria-label={`Period ${pi + 1} start`} onChange={(e) => editPeriod(pi, { startTime: e.target.value })} />
                          <button type="button" className="gel gel-silver gel-icon !min-h-[26px] !w-[26px] shrink-0" aria-label={`Remove period ${pi + 1}`} onClick={() => removePeriod(pi)}>
                            <InlineGlyph glyph="x" size={10} />
                          </button>
                        </div>
                        <input type="time" className="aero-input mt-1 !min-h-[30px] w-full !px-1.5 text-xs" value={p.endTime} aria-label={`Period ${pi + 1} end`} onChange={(e) => editPeriod(pi, { endTime: e.target.value })} />
                        {err && <p className="mt-1 text-[0.7rem] font-semibold text-[#c8411f]">{err}</p>}
                        {warn && <p className="mt-1 text-[0.7rem] font-semibold text-[#9a6200]">{warn}</p>}
                      </th>
                    );
                  })}
                  <th scope="col" className="px-1.5 py-2 align-top">
                    <GelButton size="sm" tone="silver" icon={<InlineGlyph glyph="plus" size={12} />} onClick={addPeriod} aria-label="Add period">
                      <span className="sr-only sm:not-sr-only">Period</span>
                    </GelButton>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, ri) => (
                  <tr key={ri} className="border-t border-sky-200/70">
                    <th scope="row" className="sticky left-0 z-10 bg-[#f4fbff] px-2 py-1.5 align-middle">
                      <div className="flex items-center gap-1">
                        <select
                          className={`aero-input !min-h-[32px] !px-1.5 ${r.dayGuessed ? "!border-[#e0a400] !bg-[#fff4cc]" : ""}`}
                          value={r.day}
                          aria-label={`Day for row ${ri + 1}${r.dayGuessed ? " (guessed — check it)" : ""}`}
                          title={r.dayGuessed ? `${r.dayReason ?? "The day label was hard to read"} — check it` : undefined}
                          onChange={(e) => setRows((rs) => rs.map((x, i) => (i === ri ? { ...x, day: e.target.value as DayName, dayGuessed: false, dayReason: null } : x)))}
                        >
                          {DAYS.map((d) => (
                            <option key={d}>{d}</option>
                          ))}
                        </select>
                        <button type="button" className="gel gel-silver gel-icon !min-h-[26px] !w-[26px] shrink-0" aria-label={`Remove ${r.day} row`} onClick={() => setRows((rs) => rs.filter((_, i) => i !== ri))}>
                          <InlineGlyph glyph="x" size={10} />
                        </button>
                      </div>
                    </th>
                    {r.cells.map((c, pi) => (
                      <td key={pi} className="px-1.5 py-1.5">
                        <input
                          className={`aero-input w-full ${c.flag === "low" ? "!border-[#e0a400] !bg-[#fff4cc]" : c.flag === "unrecognised" ? "!border-[#e0502e] !bg-[#ffe6da]" : ""}`}
                          list="scan-subjects"
                          value={c.subject}
                          placeholder={c.flag === "unrecognised" ? "?" : "—"}
                          title={c.reason ? `${c.reason}${c.raw ? `\nScanner read: “${c.raw}”` : ""}` : c.raw && c.raw !== c.subject ? `Scanner read: “${c.raw}”` : undefined}
                          aria-label={`${r.day} ${periods[pi]?.startTime || `period ${pi + 1}`}${c.reason ? `, check: ${c.reason}` : ""}`}
                          aria-invalid={c.flag === "unrecognised" || undefined}
                          onChange={(e) => editCell(ri, pi, e.target.value)}
                        />
                        {c.joinNext && (
                          <button
                            type="button"
                            className="mt-1 w-full truncate rounded-md border border-sky-300/80 bg-white/70 px-1.5 py-0.5 text-left text-[0.7rem] font-semibold text-[#0b6a96] hover:bg-sky-50"
                            title="Saved as one class with the next period (a lab block or double period). Click to split."
                            onClick={() => setRows((rs) => rs.map((r2, i) => (i !== ri ? r2 : { ...r2, cells: r2.cells.map((x, j) => (j !== pi ? x : { ...x, joinNext: false })) })))}
                          >
                            ⟶ continues next period
                          </button>
                        )}
                        {c.alt && (
                          <button
                            type="button"
                            className="mt-1 w-full truncate rounded-md border border-[#e0a400]/60 bg-white/70 px-1.5 py-0.5 text-left text-[0.7rem] font-semibold text-[#7a5200] hover:bg-[#fff4cc]"
                            title={`This cell is split between two subjects. Use “${c.alt}” instead of “${c.subject}”.`}
                            onClick={() =>
                              setRows((rs) => rs.map((r2, i) => (i !== ri ? r2 : { ...r2, cells: r2.cells.map((x, j) => (j !== pi ? x : { ...x, subject: x.alt!, alt: x.subject, flag: "ok", reason: null })) })))
                            }
                          >
                            ⇄ or {c.alt}
                          </button>
                        )}
                      </td>
                    ))}
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <GelButton size="sm" tone="silver" icon={<InlineGlyph glyph="plus" size={12} />} onClick={addRow}>
              Add day
            </GelButton>
            <p className="text-xs text-ink-soft">Labs across back-to-back periods are saved as one class counting 2–3 lectures.</p>
          </div>

          {hasSaturday && !saturdayIsWorking && (
            <p className="glass-inset p-2.5 text-xs text-ink-soft">
              Your photo has Saturday classes, but Saturdays are switched off. Turn on <strong>Saturday classes</strong> in the Timetable window so they count.
            </p>
          )}

          <details className="text-xs text-ink-soft">
            <summary className="cursor-pointer font-semibold">What the scanner read</summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={phase.preview} alt="Your timetable photo" className="w-full rounded-lg border border-white object-contain" />
              <pre className="glass-inset max-h-48 overflow-auto whitespace-pre-wrap p-2 font-mono text-[0.7rem]">{phase.text.trim() || "(no text)"}</pre>
            </div>
          </details>
        </div>
      )}
    </Modal>
  );
}

function minutesToTime(m: number): string {
  const c = Math.min(23 * 60 + 59, Math.max(0, m));
  return `${String(Math.floor(c / 60)).padStart(2, "0")}:${String(c % 60).padStart(2, "0")}`;
}
