"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Art } from "../aero/Art";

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
          <div className="w9x-title !pl-0" style={{ backgroundImage: "url(/reference/elements/purrr-title-bg.png)" }}>
            <Art name="purrr-title-left" h={28} alt="Purrr" />
            <span className="flex-1" />
            <button type="button" className="w9x-bitmap-btn" onClick={onClose} aria-label="Close — keep the lecture">
              <Art name="purrr-close" h={26} />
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
            <button type="button" className="w9x-bitmap-btn" onClick={onYes} aria-label="Yes — plan this skip" autoFocus>
              <Art name="purrr-yes" h={40} />
            </button>
            <button type="button" className="w9x-bitmap-btn" onClick={onYesIDo} aria-label="Yes, I do — plan it and show the simulator">
              <Art name="purrr-yes-i-do" h={40} />
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
