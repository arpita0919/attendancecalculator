"use client";

import { fmtDate } from "@/lib/attendance";
import type { Backup } from "@/lib/backup";
import type { AppState } from "@/lib/types";
import { Art } from "../aero/Art";
import { GelButton } from "../aero/GelButton";
import { InlineGlyph } from "../aero/Icons";
import { Modal } from "../aero/Modal";

interface ConfirmRestoreBackupProps {
  current: AppState;
  backup: Backup;
  onConfirm: () => void;
  onCancel: () => void;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const contents = (s: AppState) => `${count(s.subjects.length, "subject")} and ${count(s.slots.length, "class", "classes")}`;

/** Asked before an imported backup replaces data the user already has here. Closing the window cancels. */
export function ConfirmRestoreBackup({ current, backup, onConfirm, onCancel }: ConfirmRestoreBackupProps) {
  const saved = backup.state.updatedAt ? fmtDate(backup.state.updatedAt.slice(0, 10), { day: "numeric", month: "short", year: "numeric" }) : null;
  return (
    <Modal
      open
      onClose={onCancel}
      title="Restore this backup?"
      icon={<Art name="flip-phone" h={22} />}
      footer={
        <>
          <GelButton tone="silver" onClick={onCancel}>
            Cancel
          </GelButton>
          <GelButton tone="coral" onClick={onConfirm} icon={<InlineGlyph glyph="check" />}>
            Replace my data
          </GelButton>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <Art name="purrr-cat" h={40} className="shrink-0" />
        <div className="min-w-0 space-y-2 text-sm">
          <p className="font-semibold">Are you sure?</p>
          <p>
            This replaces your current <b>{contents(current)}</b> with the backup’s <b>{contents(backup.state)}</b>
            {saved ? <>, last changed {saved}</> : null}.
          </p>
          <p className="text-xs text-ink-soft">
            {backup.streak ? "Your streak, target and holidays are replaced too." : "Your target and holidays are replaced too; this older backup has no streak, so yours is kept."} Export
            first if you might want today’s data back.
          </p>
        </div>
      </div>
    </Modal>
  );
}
