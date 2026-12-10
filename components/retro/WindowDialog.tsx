"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Art } from "../aero/Art";

interface WindowDialogProps {
  open: boolean;
  children: ReactNode;
  onOk: () => void;
  onClose: () => void;
  okLabel: string;
}

/** The stacked "Window ????? [OK]" dialog with its question marks replaced by a real message. */
export function WindowDialog({ open, children, onOk, onClose, okLabel }: WindowDialogProps) {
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
      className="m-auto overflow-visible bg-transparent p-0 backdrop:bg-[rgb(0_30_80/0.3)]"
      aria-label="Window"
    >
      {open && (
        <div className="relative w-[min(408px,calc(100vw-24px))] [container-type:inline-size]" style={{ aspectRatio: "136 / 136" }}>
          <Art name="window-dialog-blank" w={408} className="absolute inset-0 h-full w-full" />
          <div
            className="absolute flex items-center justify-center text-center font-[Tahoma,Verdana,sans-serif] leading-snug text-black"
            style={{ left: "8%", top: "28%", width: "76%", height: "36%", fontSize: "max(12px, 3.6cqw)" }}
          >
            <div>{children}</div>
          </div>
          <button type="button" className="w9x-bitmap-btn absolute" style={{ left: "28.7%", top: "64.7%", width: "34.6%" }} onClick={onOk} aria-label={okLabel}>
            <Art name="window-ok" w={141} className="h-auto w-full" />
          </button>
          <button type="button" className="w9x-bitmap-btn absolute" style={{ left: "72%", top: "16.9%", width: "12.5%" }} onClick={onClose} aria-label="Cancel" autoFocus>
            <Art name="window-close" w={51} className="h-auto w-full" />
          </button>
        </div>
      )}
    </dialog>
  );
}
