"use client";

import type { SubjectRecord } from "@/lib/types";
import { Art } from "../aero/Art";
import { GelButton } from "../aero/GelButton";
import { Modal } from "../aero/Modal";

interface DeleteSubjectProps {
  subject: SubjectRecord | null;
  /** Timetable classes that go with it. */
  classes: number;
  onConfirm: (subject: SubjectRecord) => void;
  onCancel: () => void;
}

/** "Are you sure?" before deleting a subject, its attendance and its classes. */
export function DeleteSubject({ subject, classes, onConfirm, onCancel }: DeleteSubjectProps) {
  return (
    <Modal
      open={!!subject}
      onClose={onCancel}
      title="Confirm Subject Delete"
      icon={<Art name="recycle-bin-pixel" h={22} />}
      footer={
        <>
          <GelButton tone="silver" onClick={onCancel} autoFocus>
            Cancel
          </GelButton>
          <GelButton tone="coral" onClick={() => subject && onConfirm(subject)} icon={<Art name="recycle-bin-pixel" h={18} />}>
            Delete
          </GelButton>
        </>
      }
    >
      {subject && (
        <div className="flex items-start gap-3 text-sm">
          <Art name="purrr-cat" h={40} className="shrink-0" />
          <div className="min-w-0 space-y-2">
            <p>
              Delete <b className="break-words">{subject.name}</b> and its attendance ({subject.attended}/{subject.total})? This can’t be undone.
            </p>
            {classes > 0 && (
              <p className="text-ink-soft">
                Its {classes} {classes === 1 ? "class" : "classes"} in your timetable will be removed too.
              </p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
