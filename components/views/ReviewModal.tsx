"use client";

import { useMemo, useState } from "react";
import { bestMatch, percent, sortSlots, subjectKey, uid } from "@/lib/attendance";
import { DAYS, type DayName, type SubjectRecord, type TimetableSlot } from "@/lib/types";
import { GelButton } from "../aero/GelButton";
import { Art } from "../aero/Art";
import { InlineGlyph } from "../aero/Icons";
import { Modal } from "../aero/Modal";

export interface DraftSubject extends SubjectRecord {
  /** Percentage the ERP itself showed, used to flag OCR mistakes. */
  reportedPct: number | null;
}

interface ReviewModalProps {
  open: boolean;
  title: string;
  initialSubjects: DraftSubject[];
  initialSlots: TimetableSlot[];
  notes: string[];
  onClose: () => void;
  onSave: (subjects: SubjectRecord[], slots: TimetableSlot[]) => void;
}

const NEW = "__new__";
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function ReviewModal(props: ReviewModalProps) {
  // Mount the editor only while open so every review starts from fresh drafts.
  return props.open ? <ReviewBody {...props} /> : null;
}

function ReviewBody({ title, initialSubjects, initialSlots, notes, onClose, onSave }: ReviewModalProps) {
  const [subjects, setSubjects] = useState<DraftSubject[]>(initialSubjects);
  const [slots, setSlots] = useState<TimetableSlot[]>(() => sortSlots(initialSlots));
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const erpNames = subjects.map((s) => s.name.trim()).filter(Boolean);
  const erpKeys = new Set(erpNames.map(subjectKey));

  // Timetable names that don't exactly match an ERP subject → need a decision.
  const unmatched = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of slots) {
      const k = subjectKey(s.subject);
      if (s.subject.trim() && !erpKeys.has(k) && !seen.has(k)) seen.set(k, s.subject.trim());
    }
    return [...seen.values()].map((name) => ({ name, suggestion: bestMatch(name, erpNames) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, subjects]);

  const choiceFor = (name: string, suggestion: string | undefined) => mapping[subjectKey(name)] ?? suggestion ?? NEW;

  /* ── validation ── */
  const subjectErrors = subjects.map((s) => {
    if (!s.name.trim()) return "Name required";
    if (s.attended > s.total) return "Attended can’t exceed total";
    if (s.reportedPct != null && s.total > 0 && Math.abs(percent(s.attended, s.total) - s.reportedPct) > 1.5)
      return `ERP showed ${s.reportedPct}% — check the numbers`;
    return null;
  });
  const slotErrors = slots.map((s) => {
    if (!s.subject.trim()) return "Subject required";
    if (!TIME_RE.test(s.startTime) || !TIME_RE.test(s.endTime)) return "Use HH:MM";
    if (s.endTime <= s.startTime) return "Ends before it starts";
    return null;
  });
  const blocking = subjectErrors.some((e) => e && !e.startsWith("ERP showed")) || slotErrors.some(Boolean);

  const updSubject = (id: string, patch: Partial<DraftSubject>) => setSubjects((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const updSlot = (id: string, patch: Partial<TimetableSlot>) => setSlots((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const mergeInto = (fromId: string, intoId: string) => {
    const from = subjects.find((s) => s.id === fromId);
    const into = subjects.find((s) => s.id === intoId);
    if (!from || !into) return;
    setSubjects((l) =>
      l
        .filter((s) => s.id !== fromId)
        .map((s) => (s.id === intoId ? { ...s, attended: s.attended + from.attended, total: s.total + from.total, reportedPct: null } : s)),
    );
    setSlots((l) => l.map((s) => (subjectKey(s.subject) === subjectKey(from.name) ? { ...s, subject: into.name } : s)));
  };

  const save = () => {
    const finalSubjects: SubjectRecord[] = subjects.map((s) => ({ id: s.id, name: s.name.trim(), attended: s.attended, total: s.total }));
    const rename = new Map<string, string>();
    for (const u of unmatched) {
      const choice = choiceFor(u.name, u.suggestion?.name);
      if (choice === NEW) {
        if (!finalSubjects.some((s) => subjectKey(s.name) === subjectKey(u.name))) finalSubjects.push({ id: uid(), name: u.name, attended: 0, total: 0 });
      } else rename.set(subjectKey(u.name), choice);
    }
    const finalSlots = slots.map((s) => ({ ...s, subject: rename.get(subjectKey(s.subject)) ?? s.subject.trim() }));
    onSave(finalSubjects, finalSlots);
  };

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={title}
      icon={<Art name="notepad" h={24} />}
      footer={
        <>
          {blocking && <span className="mr-auto text-sm font-semibold text-[#c8411f]">Fix the highlighted rows to save.</span>}
          <GelButton tone="silver" onClick={onClose}>
            Cancel
          </GelButton>
          <GelButton tone="emerald" disabled={blocking} onClick={save} icon={<InlineGlyph glyph="check" />}>
            Save
          </GelButton>
        </>
      }
    >
    <div className="space-y-6">
      {notes.length > 0 && (
        <div className="glass-inset flex gap-3 p-3 text-sm">
          <Art name="purrr-cat" h={28} />
          <div>
            <p className="font-semibold">Things the reader flagged</p>
            {notes.map((n, i) => (
              <p key={i} className="text-ink-soft">
                {n}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* ── Attendance ── */}
      <section aria-labelledby="rv-att">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="rv-att" className="font-semibold">
            Attendance per subject <span className="font-normal text-ink-soft">({subjects.length})</span>
          </h3>
          <GelButton
            size="sm"
            tone="silver"
            icon={<InlineGlyph glyph="plus" size={12} />}
            onClick={() => setSubjects((l) => [...l, { id: uid(), name: "", attended: 0, total: 0, reportedPct: null }])}
          >
            Add subject
          </GelButton>
        </div>
        {subjects.length === 0 ? (
          <p className="glass-inset p-3 text-sm text-ink-soft">No subjects yet. Add them by hand or upload your ERP screenshot.</p>
        ) : (
          <div className="glass-inset divide-y divide-sky-200/70">
            <div className="hidden grid-cols-[minmax(0,1fr)_84px_84px_64px_150px_36px] gap-2 px-3 py-2 text-xs font-semibold text-ink-soft md:grid">
              <span>Subject</span>
              <span>Attended</span>
              <span>Total</span>
              <span>%</span>
              <span>Merge duplicate</span>
              <span />
            </div>
            {subjects.map((s, i) => (
              <div key={s.id} className="grid grid-cols-[1fr_1fr_1fr] items-center gap-2 px-3 py-2 md:grid-cols-[minmax(0,1fr)_84px_84px_64px_150px_36px]">
                <input
                  className="aero-input col-span-3 md:col-span-1"
                  value={s.name}
                  placeholder="Subject name"
                  aria-label="Subject name"
                  onChange={(e) => updSubject(s.id, { name: e.target.value })}
                />
                <NumField label="Attended" value={s.attended} onChange={(v) => updSubject(s.id, { attended: v })} />
                <NumField label="Total" value={s.total} onChange={(v) => updSubject(s.id, { total: v })} />
                <span className="text-sm font-semibold tabular-nums">{s.total ? `${percent(s.attended, s.total).toFixed(1)}%` : "—"}</span>
                <select
                  className="aero-input col-span-2 md:col-span-1"
                  value=""
                  aria-label={`Merge ${s.name || "this subject"} into another`}
                  onChange={(e) => e.target.value && mergeInto(s.id, e.target.value)}
                >
                  <option value="">Merge into…</option>
                  {subjects
                    .filter((o) => o.id !== s.id && o.name.trim())
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="gel gel-silver gel-icon justify-self-end"
                  aria-label={`Remove ${s.name || "subject"}`}
                  onClick={() => setSubjects((l) => l.filter((x) => x.id !== s.id))}
                >
                  <Art name="recycle-bin-pixel" h={18} />
                </button>
                {subjectErrors[i] && <p className={`col-span-full text-xs font-semibold ${subjectErrors[i]!.startsWith("ERP") ? "text-[#b5651d]" : "text-[#c8411f]"}`}>{subjectErrors[i]}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Matching ── */}
      {unmatched.length > 0 && (
        <section aria-labelledby="rv-match">
          <h3 id="rv-match" className="mb-1 font-semibold">
            Match timetable names to ERP subjects
          </h3>
          <p className="mb-2 text-sm text-ink-soft">Timetables often use short codes. Pick which ERP subject each one is, or keep it as a separate subject.</p>
          <div className="glass-inset divide-y divide-sky-200/70">
            {unmatched.map((u) => {
              const choice = choiceFor(u.name, u.suggestion?.name);
              return (
                <div key={u.name} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                  <span className="min-w-[8rem] flex-1 font-semibold break-words">{u.name}</span>
                  <InlineGlyph glyph="arrow" size={14} />
                  <select
                    className="aero-input min-w-[12rem] flex-[2]"
                    value={choice}
                    aria-label={`ERP subject for ${u.name}`}
                    onChange={(e) => setMapping((m) => ({ ...m, [subjectKey(u.name)]: e.target.value }))}
                  >
                    <option value={NEW}>Keep as its own subject</option>
                    {erpNames.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  {u.suggestion && choice === u.suggestion.name && <span className="pill pill-ontrack">{Math.round(u.suggestion.score * 100)}% match</span>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ── Timetable ── */}
      <section aria-labelledby="rv-tt">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="rv-tt" className="font-semibold">
            Weekly timetable <span className="font-normal text-ink-soft">({slots.length} classes)</span>
          </h3>
          <GelButton
            size="sm"
            tone="silver"
            icon={<InlineGlyph glyph="plus" size={12} />}
            onClick={() => setSlots((l) => [...l, { id: uid(), day: "Mon", subject: "", startTime: "09:00", endTime: "10:00", lectureWeight: 1 }])}
          >
            Add class
          </GelButton>
        </div>
        <datalist id="rv-subjects">
          {erpNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {slots.length === 0 ? (
          <p className="glass-inset p-3 text-sm text-ink-soft">No classes yet. Add them by hand or upload your timetable screenshot.</p>
        ) : (
          <div className="glass-inset divide-y divide-sky-200/70">
            <div className="hidden grid-cols-[84px_minmax(0,1fr)_124px_124px_76px_36px] gap-2 px-3 py-2 text-xs font-semibold text-ink-soft md:grid">
              <span>Day</span>
              <span>Subject</span>
              <span>Start</span>
              <span>End</span>
              <span title="How many lectures this class counts as. Labs are often 2 or 3.">Weight</span>
              <span />
            </div>
            {slots.map((s, i) => (
              <div key={s.id} className="grid grid-cols-[84px_1fr_1fr] items-center gap-2 px-3 py-2 md:grid-cols-[84px_minmax(0,1fr)_124px_124px_76px_36px]">
                <select className="aero-input" value={s.day} aria-label="Day" onChange={(e) => updSlot(s.id, { day: e.target.value as DayName })}>
                  {DAYS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
                <input
                  className="aero-input col-span-2 md:col-span-1"
                  list="rv-subjects"
                  value={s.subject}
                  placeholder="Subject"
                  aria-label="Subject"
                  onChange={(e) => updSlot(s.id, { subject: e.target.value })}
                />
                <input type="time" className="aero-input" value={s.startTime} aria-label="Start time" onChange={(e) => updSlot(s.id, { startTime: e.target.value })} />
                <input type="time" className="aero-input" value={s.endTime} aria-label="End time" onChange={(e) => updSlot(s.id, { endTime: e.target.value })} />
                <NumField label="Lecture weight" value={s.lectureWeight} min={1} max={6} onChange={(v) => updSlot(s.id, { lectureWeight: Math.max(1, v) })} />
                <button type="button" className="gel gel-silver gel-icon justify-self-end" aria-label="Remove class" onClick={() => setSlots((l) => l.filter((x) => x.id !== s.id))}>
                  <Art name="recycle-bin-pixel" h={18} />
                </button>
                {slotErrors[i] && <p className="col-span-full text-xs font-semibold text-[#c8411f]">{slotErrors[i]}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

    </div>
    </Modal>
  );
}

function NumField({ label, value, onChange, min = 0, max = 9999 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      className="aero-input w-full tabular-nums"
      aria-label={label}
      value={Number.isFinite(value) ? value : ""}
      onChange={(e) => {
        const n = Math.round(Number(e.target.value));
        onChange(Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min);
      }}
    />
  );
}
