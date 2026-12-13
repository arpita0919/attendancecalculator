"use client";

import type { SubjectRecord } from "@/lib/types";
import { Art } from "../aero/Art";
import { GelButton } from "../aero/GelButton";
import { Modal } from "../aero/Modal";

interface DroppedSubjectsProps {
  subjects: SubjectRecord[];
  onRemove: () => void;
  onKeep: () => void;
}

/** Asked after a timetable save: these subjects no longer have any classes. Closing the window keeps them. */
export function DroppedSubjects({ subjects, onRemove, onKeep }: DroppedSubjectsProps) {
  const one = subjects.length === 1;
  return (
    <Modal
      open
      onClose={onKeep}
      title={one ? "Subject not in your new timetable" : "Subjects not in your new timetable"}
      icon={<Art name="recycle-bin-pixel" h={22} />}
      footer={
        <>
          <GelButton tone="silver" onClick={onKeep}>
            Keep
          </GelButton>
          <GelButton tone="coral" onClick={onRemove} icon={<Art name="recycle-bin-pixel" h={18} />}>
            Remove
          </GelButton>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <Art name="purrr-cat" h={40} className="shrink-0" />
        <div className="min-w-0 space-y-3 text-sm">
          <p>
            {one ? "This subject had classes before, but has none" : `These ${subjects.length} subjects had classes before, but have none`} in the timetable you just
            saved. Remove {one ? "it" : "them"} and {one ? "its" : "their"} attendance, or keep {one ? "it" : "them"}?
          </p>
          <ul className="glass-inset divide-y divide-white/70 text-sm">
            {subjects.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 truncate font-semibold">{s.name}</span>
                <span className="shrink-0 tabular-nums text-ink-soft">
                  {s.attended}/{s.total}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-soft">Keep holds on to the attendance counts; you can delete a subject later on the Timetable screen.</p>
        </div>
      </div>
    </Modal>
  );
}
