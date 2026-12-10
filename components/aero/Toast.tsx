"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Art } from "./Art";

type Tone = "info" | "success" | "error";
interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
}

const Ctx = createContext<(text: string, tone?: Tone) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);

  const push = useCallback((text: string, tone: Tone = "info") => {
    const id = next.current++;
    setItems((s) => [...s.slice(-2), { id, text, tone }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), tone === "error" ? 7000 : 3800);
  }, []);

  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed top-3 right-3 z-[60] flex w-[min(380px,calc(100vw-24px))] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="glass toast-in pointer-events-auto flex items-start gap-3 px-3 py-2.5 text-sm" role={t.tone === "error" ? "alert" : "status"}>
            <Art name={t.tone === "error" ? "window-close" : t.tone === "success" ? "star" : "msn-glass"} h={t.tone === "error" ? 20 : 28} />
            <p className="pt-0.5 leading-snug">{t.text}</p>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  return useContext(Ctx);
}
