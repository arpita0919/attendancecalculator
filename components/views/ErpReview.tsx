"use client";

import { useState } from "react";
import { percent } from "@/lib/attendance";
import { checkCounts, duplicateTargets, matchCourses, type ErpDecision, type ErpParse, type ErpRow } from "@/lib/erpOcr";
import type { SubjectRecord } from "@/lib/types";
import { Art } from "../aero/Art";
import { GelButton } from "../aero/GelButton";
import { InlineGlyph } from "../aero/Icons";
import { Modal } from "../aero/Modal";

const NEW = "__new__";

interface Draft extends ErpRow {
  key: number;
  /** Existing subject id, or NEW. */
  target: string;
  /** False until the user OKs a match the matcher wasn't sure about. */
  confirmed: boolean;
  score: number;
}

interface ErpReviewProps {
  parse: ErpParse;
  preview: string;
  subjects: SubjectRecord[];
  onClose: () => void;
  onRescan: () => void;
  onSave: (decisions: ErpDecision[]) => void;
}

/** Editable review of the scanned ERP table; nothing is saved until "Save attendance". */
export function ErpReview({ parse, preview, subjects, onClose, onRescan, onSave }: ErpReviewProps) {
  const [rows, setRows] = useState<Draft[]>(() => {
    const matches = matchCourses(parse.rows, subjects);
    return parse.rows.map((r, i) => ({ ...r, key: i, target: matches[i].subjectId ?? NEW, confirmed: matches[i].sure, score: matches[i].score }));
  });

  const update = (key: number, patch: Partial<Draft>) =>
    setRows((rs) =>
      rs.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        // Re-check the numbers whenever they change (against the percentage the ERP printed).
        if ("attended" in patch || "delivered" in patch) Object.assign(next, checkCounts(next.attended, next.delivered, next.percent));
        return next;
      }),
    );

  const decisions: ErpDecision[] = rows.map((r) => ({ course: r.course.trim(), code: r.code, attended: r.attended ?? 0, delivered: r.delivered ?? 0, subjectId: r.target === NEW ? null : r.target }));
  const dups = duplicateTargets(decisions);
  const problems = rows.map((r) => {
    if (r.attended === null || r.delivered === null) return "Enter attended and delivered";
    if (r.attended > r.delivered) return "Attended can’t be more than delivered";
    if (r.target === NEW && !r.course.trim()) return "Name the course";
    if (r.target !== NEW && dups.has(r.target)) return "Two rows point at this subject — pick another or “New subject”";
    if (!r.confirmed) return "Confirm this match";
    return null;
  });
  const blocking = problems.some(Boolean);
  const toCheck = rows.filter((r) => r.flag !== "ok").length;
  const nameOf = (id: string) => subjects.find((s) => s.id === id)?.name ?? "";

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title="Check your scanned attendance"
      icon={<Art name="cd-music-note" h={24} />}
      footer={
        <>
          <span className="mr-auto text-sm">
            {blocking ? (
              <span className="font-semibold text-[#c8411f]">Fix or confirm the highlighted rows to save.</span>
            ) : toCheck ? (
              <span className="font-semibold text-[#9a6200]">
                {toCheck} {toCheck === 1 ? "row needs" : "rows need"} a look
              </span>
            ) : (
              <span className="text-ink-soft">All numbers check out.</span>
            )}
          </span>
          <GelButton tone="silver" onClick={onRescan}>
            Use another image
          </GelButton>
          <GelButton tone="emerald" disabled={blocking || rows.length === 0} onClick={() => onSave(decisions)} icon={<InlineGlyph glyph="check" />}>
            Save attendance
          </GelButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-soft">
          <span>Each course updates the subject it’s matched to. Other subjects aren’t touched.</span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border border-[#e0a400] bg-[#fff4cc]" /> double-check
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border border-[#e0502e] bg-[#ffe6da]" /> needs fixing
          </span>
        </div>

        {!parse.headerFound && (
          <p className="glass-inset p-2.5 text-xs text-ink-soft">
            The column headings weren’t readable, so rows were read by their shape. Check that each course name is right.
          </p>
        )}

        <div className="glass-inset aero-scroll overflow-x-auto">
          <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-ink-soft">
                <th scope="col" className="w-[40%] px-2 py-2">Course (as read)</th>
                <th scope="col" className="w-[26%] px-2 py-2">Your subject</th>
                <th scope="col" className="w-[84px] px-2 py-2">Attended</th>
                <th scope="col" className="w-[84px] px-2 py-2">Delivered</th>
                <th scope="col" className="w-[84px] px-2 py-2">%</th>
                <th scope="col" className="w-[36px] px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const problem = problems[i];
                const tone = problem && r.confirmed ? "bad" : r.flag !== "ok" || !r.confirmed ? "warn" : null;
                const rowBg = tone === "bad" ? "bg-[#ffe6da]/70" : tone === "warn" ? "bg-[#fff4cc]/70" : "";
                return (
                  <tr key={r.key} className={`align-top ${rowBg}`}>
                    <td className="border-t border-sky-200/70 px-2 py-2">
                      <input className="aero-input w-full" value={r.course} aria-label={`Course name, row ${i + 1}`} onChange={(e) => update(r.key, { course: e.target.value })} />
                      {r.code && <span className="mt-0.5 block text-[0.7rem] text-ink-faint tabular-nums">{r.code}</span>}
                    </td>
                    <td className="border-t border-sky-200/70 px-2 py-2">
                      <div className="flex items-center gap-1.5">
                        <select
                          className={`aero-input min-w-0 flex-1 ${!r.confirmed ? "!border-[#e0a400]" : ""}`}
                          value={r.target}
                          aria-label={`Subject for ${r.course || `row ${i + 1}`}`}
                          onChange={(e) => update(r.key, { target: e.target.value, confirmed: true })}
                        >
                          <option value={NEW}>New subject: {r.course || "…"}</option>
                          {subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        {!r.confirmed && (
                          <GelButton size="sm" tone="emerald" onClick={() => update(r.key, { confirmed: true })} aria-label={`Confirm ${r.course} is ${nameOf(r.target)}`}>
                            OK
                          </GelButton>
                        )}
                      </div>
                      {!r.confirmed && r.target !== NEW && (
                        <p className="mt-1 text-[0.72rem] font-semibold text-[#7a5200]">
                          Is “{r.course}” your “{nameOf(r.target)}”? ({Math.round(r.score * 100)}% sure)
                        </p>
                      )}
                    </td>
                    <td className="border-t border-sky-200/70 px-2 py-2">
                      <CountField label={`Attended, ${r.course}`} value={r.attended} onChange={(v) => update(r.key, { attended: v })} />
                    </td>
                    <td className="border-t border-sky-200/70 px-2 py-2">
                      <CountField label={`Delivered, ${r.course}`} value={r.delivered} onChange={(v) => update(r.key, { delivered: v })} />
                    </td>
                    <td className="border-t border-sky-200/70 px-2 py-2 tabular-nums">
                      <span className="font-semibold">{r.attended !== null && r.delivered ? `${percent(r.attended, r.delivered).toFixed(1)}%` : "—"}</span>
                      {r.percent !== null && <span className="block text-[0.7rem] text-ink-soft">ERP: {r.percent}%</span>}
                    </td>
                    <td className="border-t border-sky-200/70 px-2 py-2">
                      <button type="button" className="gel gel-silver gel-icon" aria-label={`Leave out ${r.course || `row ${i + 1}`}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                        <Art name="recycle-bin-pixel" h={18} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {rows.some((r, i) => problems[i] || r.reason) && (
          <ul className="space-y-1 text-xs">
            {rows.map((r, i) =>
              problems[i] || r.reason ? (
                <li key={r.key} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{r.course || `Row ${i + 1}`}:</span>
                  <span className={problems[i] && r.confirmed ? "text-[#c8411f]" : "text-[#7a5200]"}>{problems[i] ?? r.reason}</span>
                  {r.suggestion && (
                    <button
                      type="button"
                      className="rounded-md border border-[#e0a400]/70 bg-white/80 px-1.5 py-0.5 font-semibold text-[#7a5200] hover:bg-[#fff4cc]"
                      onClick={() => update(r.key, { [r.suggestion!.field]: r.suggestion!.value })}
                    >
                      Use {r.suggestion.value} {r.suggestion.field}
                    </button>
                  )}
                </li>
              ) : null,
            )}
          </ul>
        )}

        {parse.skipped.length > 0 && (
          <p className="text-xs text-ink-soft">
            Skipped: {parse.skipped.map((s) => `${s.course} (${s.reason === "N/A" ? "N/A" : s.reason === "None delivered" ? "no lectures yet" : "totals"})`).join(", ")}.
          </p>
        )}

        <details className="text-xs text-ink-soft">
          <summary className="cursor-pointer font-semibold">Your screenshot</summary>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Your ERP screenshot" className="mt-2 max-h-72 w-full rounded-lg border border-white object-contain" />
        </details>
      </div>
    </Modal>
  );
}

function CountField({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={9999}
      className={`aero-input w-full tabular-nums ${value === null ? "!border-[#e0502e] !bg-[#ffe6da]" : ""}`}
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => {
        const n = Math.round(Number(e.target.value));
        onChange(e.target.value === "" || !Number.isFinite(n) ? null : Math.max(0, Math.min(9999, n)));
      }}
    />
  );
}
