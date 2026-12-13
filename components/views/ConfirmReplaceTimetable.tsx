"use client";

import { Art } from "../aero/Art";
import { GelButton } from "../aero/GelButton";
import { InlineGlyph } from "../aero/Icons";
import { Modal } from "../aero/Modal";

interface ConfirmReplaceTimetableProps {
  /** The user's own classes that the scan would replace. */
  current: number;
  /** Classes the scan would save instead. */
  incoming: number;
  onConfirm: () => void;
  onCancel: () => void;
}

const classes = (n: number) => `${n} ${n === 1 ? "class" : "classes"}`;

/** Asked before a scanned timetable replaces the user's classes. Closing the window cancels. */
export function ConfirmReplaceTimetable({ current, incoming, onConfirm, onCancel }: ConfirmReplaceTimetableProps) {
  return (
    <Modal
      open
      onClose={onCancel}
      title="Replace your timetable?"
      icon={<Art name="notepad" h={22} />}
      footer={
        <>
          <GelButton tone="silver" onClick={onCancel}>
            Cancel
          </GelButton>
          <GelButton tone="coral" onClick={onConfirm} icon={<InlineGlyph glyph="check" />}>
            Replace timetable
          </GelButton>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <Art name="purrr-cat" h={40} className="shrink-0" />
        <div className="min-w-0 space-y-2 text-sm">
          <p className="font-semibold">Are you sure?</p>
          <p>
            Saving this scan replaces your current <b>{classes(current)}</b> with the <b>{classes(incoming)}</b> from the image.
          </p>
          <p className="text-xs text-ink-soft">Your attendance counts are kept. Cancel to go back and keep checking the scan.</p>
        </div>
      </div>
    </Modal>
  );
}
