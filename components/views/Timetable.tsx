"use client";

import { useState, type CSSProperties } from "react";
import { percent, sortSlots, subjectKey, uid } from "@/lib/attendance";
import { useStore } from "@/lib/store";
import { DAYS, type DayName, type SubjectRecord, type TimetableSlot } from "@/lib/types";
import { GelButton } from "../aero/GelButton";
import { Art } from "../aero/Art";
import { dragProps } from "../aero/Desktop";
import { InlineGlyph } from "../aero/Icons";
import { Modal } from "../aero/Modal";
import { Window } from "../aero/Window";
import { useToast } from "../aero/Toast";
import { DeleteSubject } from "./DeleteSubject";

/** [gradient top, gradient bottom, ink] per subject hue: pastel glass by day, deeper jewel tones by night. */
type ChipTone = readonly [top: string, bottom: string, ink: string];
const CHIP_HUES: readonly { day: ChipTone; night: ChipTone }[] = [
  { day: ["#e2f9ff", "#9fe3f7", "#0b7fb0"], night: ["#123f52", "#0d5a6e", "#a6e9fb"] },
  { day: ["#eaffd9", "#b4ee8e", "#2d8a1c"], night: ["#1f4224", "#2a5a2a", "#bdf0a0"] },
  { day: ["#efe8ff", "#c6b8fb", "#5641c4"], night: ["#2e2756", "#3e3275", "#d3c9ff"] },
  { day: ["#fff0e0", "#ffc89a", "#b8521f"], night: ["#4d2c18", "#6a3a1d", "#ffcfa8"] },
  { day: ["#e6f1ff", "#a9cbff", "#1f5bb8"], night: ["#18325a", "#20457a", "#b9d4ff"] },
  { day: ["#fff9d6", "#f6e27a", "#8a6d00"], night: ["#453c12", "#5e5116", "#f4e49a"] },
  { day: ["#ffe6f2", "#f9b4d4", "#a83270"], night: ["#4d1f37", "#6a2a4b", "#f8bfdb"] },
];

/** Both tones as CSS variables; the chip's day/dark utilities pick which set to paint. */
function chipVars({ day, night }: (typeof CHIP_HUES)[number]): CSSProperties {
  return {
    "--chip-top": day[0], "--chip-bottom": day[1], "--chip-ink": day[2], "--chip-edge": `${day[2]}66`,
    "--chip-top-n": night[0], "--chip-bottom-n": night[1], "--chip-ink-n": night[2], "--chip-edge-n": `${night[2]}40`,
  } as CSSProperties;
}

export function hueFor(name: string) {
  let h = 0;
  for (const c of subjectKey(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CHIP_HUES[h % CHIP_HUES.length];
}

export function Timetable() {
  const { state, setSlots, setSubjects, updateSettings, deleteSubject } = useStore();
  const toast = useToast();
  const [editing, setEditing] = useState<TimetableSlot | null>(null);
  const [deleting, setDeleting] = useState<SubjectRecord | null>(null);
  const hasSat = state.slots.some((s) => s.day === "Sat");
  const days: DayName[] = DAYS.filter((d) => d !== "Sun" && (d !== "Sat" || state.settings.saturdayIsWorking || hasSat));
  const sorted = sortSlots(state.slots);
  const subjectNames = state.subjects.map((s) => s.name);

  const saveSlot = (slot: TimetableSlot) => {
    setSlots((l) => (l.some((s) => s.id === slot.id) ? l.map((s) => (s.id === slot.id ? slot : s)) : [...l, slot]));
    if (slot.subject.trim() && !state.subjects.some((s) => subjectKey(s.name) === subjectKey(slot.subject))) {
      setSubjects((l) => [...l, { id: uid(), name: slot.subject.trim(), attended: 0, total: 0 }]);
    }
    setEditing(null);
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      <Window
        id="week"
        title="Weekly timetable"
        icon={<Art name="notepad" h={26} />}
        actions={
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#27bfe8]"
              checked={state.settings.saturdayIsWorking}
              onChange={(e) => updateSettings({ saturdayIsWorking: e.target.checked })}
            />
            Saturday classes
          </label>
        }
      >
        <p className="mb-3 hidden text-xs text-ink-soft xl:block">Click a class to edit it, or drag it onto the Recycle Bin on the desktop to delete it.</p>
        {hasSat && !state.settings.saturdayIsWorking && (
          <p className="mb-3 rounded-lg border border-[#ffc9a8] bg-[#fff3ea]/90 p-2 text-xs font-semibold text-[#a83a18]">
            Your timetable has Saturday classes, but Saturdays are switched off — plans ignore them. Turn on “Saturday classes” if they’re real.
          </p>
        )}
        <div className={`grid gap-3 sm:grid-cols-2 ${days.length === 6 ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}>
          {days.map((d) => {
            const list = sorted.filter((s) => s.day === d);
            return (
              <div key={d} className="glass-inset flex flex-col p-2.5">
                <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-bold">
                  {d}
                  <span className="text-xs font-semibold text-ink-faint">{list.reduce((n, s) => n + s.lectureWeight, 0)} lec</span>
                </h3>
                <ul className="flex flex-1 flex-col gap-1.5">
                  {list.map((s) => {
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          {...dragProps({ kind: "slot", id: s.id, label: `${d} ${s.startTime} ${s.subject}` })}
                          onClick={() => setEditing(s)}
                          className="relative w-full overflow-hidden rounded-lg border border-(--chip-edge) bg-[linear-gradient(180deg,var(--chip-top),var(--chip-bottom))] px-2.5 py-2 text-left text-(--chip-ink) shadow-[inset_0_1px_0_#fff,0_1px_3px_rgb(0_40_90/0.2)] transition-[box-shadow,transform] hover:shadow-[inset_0_1px_0_#fff,0_0_12px_rgb(80_200_255/0.6)] active:scale-[0.98] dark:border-(--chip-edge-n) dark:bg-[linear-gradient(180deg,var(--chip-top-n),var(--chip-bottom-n))] dark:text-(--chip-ink-n) dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_3px_rgb(0_0_0/0.4)] dark:hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_0_10px_rgb(80_200_255/0.35)]"
                          style={chipVars(hueFor(s.subject))}
                          aria-label={`Edit ${s.subject}, ${d} ${s.startTime}`}
                        >
                          <span className="block text-[0.7rem] font-semibold tabular-nums opacity-80">
                            {s.startTime}–{s.endTime}
                            {s.lectureWeight > 1 && <span className="ml-1 rounded-full bg-white/70 px-1.5">×{s.lectureWeight}</span>}
                          </span>
                          <span className="block text-sm leading-snug font-semibold break-words">{s.subject}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button
                  type="button"
                  onClick={() => setEditing({ id: uid(), day: d, subject: "", startTime: "09:00", endTime: "10:00", lectureWeight: 1 })}
                  className="mt-2 flex items-center justify-center gap-1 rounded-lg border border-dashed border-sky-300 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-white/70"
                >
                  <InlineGlyph glyph="plus" size={12} /> Add class
                </button>
              </div>
            );
          })}
        </div>
      </Window>

      <Window
        id="counts"
        title="Attendance counts"
        icon={<Art name="msn-buddies" h={24} />}
        actions={
          <GelButton size="sm" tone="silver" icon={<InlineGlyph glyph="plus" size={12} />} onClick={() => setSubjects((l) => [...l, { id: uid(), name: `New subject ${l.length + 1}`, attended: 0, total: 0 }])}>
            Add subject
          </GelButton>
        }
      >
        {state.subjects.length === 0 ? (
          <p className="text-sm text-ink-soft">No subjects yet.</p>
        ) : (
          <div className="glass-inset divide-y divide-sky-200/70">
            <div className="hidden grid-cols-[minmax(0,1fr)_96px_96px_70px_36px] gap-2 px-3 py-2 text-xs font-semibold text-ink-soft sm:grid">
              <span>Subject</span>
              <span>Attended</span>
              <span>Total</span>
              <span>%</span>
              <span />
            </div>
            {state.subjects.map((s) => {
              const bad = s.attended > s.total;
              return (
                <div key={s.id} className="grid grid-cols-[1fr_1fr_60px_36px] items-center gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_96px_96px_70px_36px]">
                  <input
                    className="aero-input col-span-4 sm:col-span-1"
                    value={s.name}
                    aria-label="Subject name"
                    onChange={(e) => {
                      const oldKey = subjectKey(s.name);
                      const name = e.target.value;
                      setSubjects((l) => l.map((x) => (x.id === s.id ? { ...x, name, sample: undefined, own: true } : x)));
                      // keep timetable classes attached to the renamed subject
                      setSlots((l) => l.map((x) => (subjectKey(x.subject) === oldKey ? { ...x, subject: name } : x)));
                    }}
                  />
                  <Num label={`${s.name} attended`} value={s.attended} onChange={(v) => setSubjects((l) => l.map((x) => (x.id === s.id ? { ...x, attended: v, sample: undefined, own: true } : x)))} />
                  <Num label={`${s.name} total`} value={s.total} onChange={(v) => setSubjects((l) => l.map((x) => (x.id === s.id ? { ...x, total: v, sample: undefined, own: true } : x)))} />
                  <span className={`text-sm font-bold tabular-nums ${bad ? "text-[#c8411f]" : ""}`}>{bad ? "!" : s.total ? `${percent(s.attended, s.total).toFixed(1)}%` : "—"}</span>
                  <button type="button" className="gel gel-silver gel-icon justify-self-end" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}>
                    <Art name="recycle-bin-pixel" h={18} />
                  </button>
                  {bad && <p className="col-span-full text-xs font-semibold text-[#c8411f]">Attended is higher than total — please fix this count.</p>}
                </div>
              );
            })}
          </div>
        )}
      </Window>

      <DeleteSubject
        subject={deleting}
        classes={deleting ? state.slots.filter((sl) => subjectKey(sl.subject) === subjectKey(deleting.name)).length : 0}
        onCancel={() => setDeleting(null)}
        onConfirm={(sub) => {
          deleteSubject(sub.id);
          setDeleting(null);
          toast(`Deleted ${sub.name}.`, "success");
        }}
      />
      <SlotEditor slot={editing} subjects={subjectNames} onClose={() => setEditing(null)} onSave={saveSlot} onDelete={(id) => { setSlots((l) => l.filter((s) => s.id !== id)); setEditing(null); }} isNew={!!editing && !state.slots.some((s) => s.id === editing.id)} />
    </div>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      className="aero-input w-full tabular-nums"
      aria-label={label}
      value={value}
      onChange={(e) => {
        const n = Math.round(Number(e.target.value));
        onChange(Number.isFinite(n) ? Math.max(0, n) : 0);
      }}
    />
  );
}

function SlotEditor({
  slot,
  subjects,
  onClose,
  onSave,
  onDelete,
  isNew,
}: {
  slot: TimetableSlot | null;
  subjects: string[];
  onClose: () => void;
  onSave: (s: TimetableSlot) => void;
  onDelete: (id: string) => void;
  isNew: boolean;
}) {
  return (
    <Modal open={slot !== null} onClose={onClose} title={isNew ? "Add class" : "Edit class"} icon={<Art name="notepad" h={24} />}>
      {slot && <SlotForm key={slot.id} slot={slot} subjects={subjects} onSave={onSave} onDelete={isNew ? undefined : () => onDelete(slot.id)} onCancel={onClose} />}
    </Modal>
  );
}

function SlotForm({ slot, subjects, onSave, onDelete, onCancel }: { slot: TimetableSlot; subjects: string[]; onSave: (s: TimetableSlot) => void; onDelete?: () => void; onCancel: () => void }) {
  const [d, setD] = useState(slot);
  const invalid = !d.subject.trim() || !d.startTime || !d.endTime || d.endTime <= d.startTime;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) onSave({ ...d, subject: d.subject.trim() });
      }}
    >
      <label className="block text-sm font-semibold">
        Subject
        <input className="aero-input mt-1 w-full" list="slot-subjects" value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value })} autoFocus required />
        <datalist id="slot-subjects">
          {subjects.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </label>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="block text-sm font-semibold">
          Day
          <select className="aero-input mt-1 w-full" value={d.day} onChange={(e) => setD({ ...d, day: e.target.value as DayName })}>
            {DAYS.filter((x) => x !== "Sun").map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Weight
          <input type="number" min={1} max={6} className="aero-input mt-1 w-full" value={d.lectureWeight} onChange={(e) => setD({ ...d, lectureWeight: Math.min(6, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} />
        </label>
        <label className="block text-sm font-semibold">
          Start
          <input type="time" className="aero-input mt-1 w-full" value={d.startTime} onChange={(e) => setD({ ...d, startTime: e.target.value })} />
        </label>
        <label className="block text-sm font-semibold">
          End
          <input type="time" className="aero-input mt-1 w-full" value={d.endTime} onChange={(e) => setD({ ...d, endTime: e.target.value })} />
        </label>
      </div>
      <p className="text-xs text-ink-soft">Weight is how many attendance lectures this class counts as — labs are usually 2 or 3.</p>
      {d.endTime && d.startTime && d.endTime <= d.startTime && <p className="text-xs font-semibold text-[#c8411f]">End time must be after start time.</p>}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        {onDelete && (
          <GelButton tone="coral" className="mr-auto" onClick={onDelete} icon={<Art name="recycle-bin-pixel" h={18} />}>
            Delete
          </GelButton>
        )}
        <GelButton tone="silver" onClick={onCancel}>
          Cancel
        </GelButton>
        <GelButton tone="emerald" type="submit" disabled={invalid} icon={<InlineGlyph glyph="check" />}>
          Save
        </GelButton>
      </div>
    </form>
  );
}
