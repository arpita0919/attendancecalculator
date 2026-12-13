"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Art } from "../aero/Art";
import { W98Glyph } from "./W98Glyph";

interface PurrrDialogProps {
  open: boolean;
  question: ReactNode;
  detail?: ReactNode;
  onYes: () => void;
  onYesIDo: () => void;
  onClose: () => void;
}

/** The retro "Purrr — Do you love cats?" box, repurposed for bunk confirmations. */
export function PurrrDialog({ open, question, detail, onYes, onYesIDo, onClose }: PurrrDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="w9x m-auto w-[min(420px,calc(100vw-24px))] p-0 backdrop:bg-[rgb(0_30_80/0.3)]"
      aria-label="Purrr"
    >
      {open && (
        <>
          <div className="w9x-title">
            <span className="flex-1">Purrr</span>
            <button type="button" className="w98-btn w98-cap h-[22px] w-[24px]" onClick={onClose} aria-label="Close — keep the lecture">
              <W98Glyph name="close" className="h-[14px] w-[14px]" />
            </button>
          </div>
          <div className="flex items-start gap-4 px-5 pt-5 pb-3">
            <Art name="purrr-cat" h={54} />
            <div className="min-w-0 pt-1 text-[0.95rem]">
              <p className="font-semibold">{question}</p>
              {detail && <p className="mt-1 text-[0.8rem] text-[#333]">{detail}</p>}
            </div>
          </div>
          <div className="flex justify-center gap-6 px-5 pb-5">
            <button type="button" className="w98-btn w98-btn-default h-[40px] w-[108px]" onClick={onYes} aria-label="Yes — plan this skip" autoFocus>
              <span>Yes</span>
            </button>
            <button type="button" className="w98-btn h-[40px] w-[106px]" onClick={onYesIDo} aria-label="Yes, I do — plan it and show the simulator">
              <span>Yes, I do</span>
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
