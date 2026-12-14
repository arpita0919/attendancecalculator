"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Art } from "./Art";
import { GelButton } from "./GelButton";

type Tone = "info" | "success" | "error";
/** A button on the toast (e.g. Undo); clicking it runs onClick and closes the toast. */
interface ToastAction {
  label: string;
  onClick: () => void;
}
interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
  action?: ToastAction;
}

type Push = (text: string, tone?: Tone, opts?: { action?: ToastAction }) => void;
const Ctx = createContext<Push>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => setItems((s) => s.filter((t) => t.id !== id)), []);

  const push = useCallback<Push>(
    (text, tone = "info", opts) => {
      const id = next.current++;
      setItems((s) => [...s.slice(-2), { id, text, tone, action: opts?.action }]);
      // A toast with a button stays a little longer so there's time to reach it.
      setTimeout(() => dismiss(id), tone === "error" ? 7000 : opts?.action ? 6000 : 3800);
    },
    [dismiss],
  );

  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed top-3 right-3 z-[60] flex w-[min(380px,calc(100vw-24px))] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="glass toast-in pointer-events-auto flex items-start gap-3 px-3 py-2.5 text-sm" role={t.tone === "error" ? "alert" : "status"}>
            <Art name={t.tone === "error" ? "window-close" : t.tone === "success" ? "star" : "msn-glass"} h={t.tone === "error" ? 20 : 28} />
            <p className="min-w-0 flex-1 pt-0.5 leading-snug">{t.text}</p>
            {t.action && (
              <GelButton
                size="sm"
                tone="silver"
                className="shrink-0 self-center"
                onClick={() => {
                  dismiss(t.id);
                  t.action!.onClick();
                }}
              >
                {t.action.label}
              </GelButton>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  return useContext(Ctx);
}
