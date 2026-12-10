"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { InlineGlyph } from "./Icons";

interface ModalProps {
  open: boolean;
  title: ReactNode;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

/** Native <dialog> dressed as an Aero glass window (focus trap + Esc for free). */
export function Modal({ open, title, icon, onClose, children, footer, wide }: ModalProps) {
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
      className={`glass m-auto w-[calc(100vw-24px)] overflow-hidden p-0 text-ink backdrop:bg-[rgb(0_40_90/0.35)] backdrop:backdrop-blur-[3px] ${wide ? "max-w-5xl" : "max-w-lg"}`}
      style={{ maxHeight: "calc(100dvh - 24px)", background: "linear-gradient(180deg, rgb(255 255 255 / .86), rgb(236 248 255 / .8))" }}
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-24px)] flex-col">
          <header className="window-titlebar shrink-0">
            {icon}
            <h2 className="window-title flex-1 truncate">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="gel gel-coral gel-icon !min-h-[26px] !w-[38px] rounded-[7px]"
            >
              <InlineGlyph glyph="x" size={14} />
            </button>
          </header>
          <div className="aero-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">{children}</div>
          {footer && <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/80 bg-white/40 px-4 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
