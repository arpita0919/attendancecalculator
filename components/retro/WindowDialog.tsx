"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { W98Glyph } from "./W98Glyph";

// The stacked windows' geometry, in the original 136 × 136 artwork's pixels, as % boxes.
const S = 136;
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
  position: "absolute",
  left: `${(x / S) * 100}%`,
  top: `${(y / S) * 100}%`,
  width: `${(w / S) * 100}%`,
  height: `${(h / S) * 100}%`,
});
const u = (n: number) => `calc(${n} * 100cqw / ${S})`;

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
          {/* the window behind, of which only the top edge shows */}
          <div aria-hidden className="w98-raised" style={box(17, 7, 113, 111)} />
          <div aria-hidden className="w98-titlebar" style={box(19, 9, 109, 6)} />
          {/* the dialog itself */}
          <div className="w98-raised" style={box(6, 15, 115, 116)} />
          <div className="w98-titlebar flex items-center font-[Tahoma,Verdana,sans-serif]" style={{ ...box(8, 17, 111, 24), fontSize: u(13), paddingLeft: u(4) }}>
            Window
          </div>
          <div
            className="absolute flex items-center justify-center text-center font-[Tahoma,Verdana,sans-serif] leading-snug text-black"
            style={{ left: "8%", top: "28%", width: "76%", height: "36%", fontSize: "max(12px, 3.6cqw)" }}
          >
            <div>{children}</div>
          </div>
          <button type="button" className="w98-btn w98-btn-default" style={{ ...box(39, 88, 47, 30), fontSize: u(12) }} onClick={onOk} aria-label={okLabel}>
            <span>OK</span>
          </button>
          <button type="button" className="w98-btn w98-cap" style={box(98, 22, 17, 15)} onClick={onClose} aria-label="Cancel" autoFocus>
            <W98Glyph name="close" className="h-[70%] w-auto" />
          </button>
        </div>
      )}
    </dialog>
  );
}
