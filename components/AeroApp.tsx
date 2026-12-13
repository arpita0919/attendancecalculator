"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SimProvider } from "@/lib/sim";
import { StoreProvider, useStore } from "@/lib/store";
import type { ViewId } from "@/lib/types";
import { Art } from "./aero/Art";
import { DeskProvider, Scenery } from "./aero/Desktop";
import { NAV, Taskbar } from "./aero/Taskbar";
import { ToastProvider, useToast } from "./aero/Toast";
import { Dashboard } from "./views/Dashboard";
import { RecoveryPlan } from "./views/RecoveryPlan";
import { SkipAdvisor } from "./views/SkipAdvisor";
import { Timetable } from "./views/Timetable";
import { UploadSetup } from "./views/UploadSetup";

const VIEW_IDS = NAV.map((n) => n.id);

function readHash(): ViewId | null {
  const h = window.location.hash.slice(1) as ViewId;
  return VIEW_IDS.includes(h) ? h : null;
}

/** Shows the store's one-off load note (e.g. leftover sample data was cleared) as a toast. */
function LoadNotice() {
  const { loadNotice, dismissLoadNotice } = useStore();
  const toast = useToast();
  const shown = useRef(false);
  useEffect(() => {
    if (!loadNotice || shown.current) return;
    shown.current = true;
    toast(loadNotice, "success");
    dismissLoadNotice();
  }, [loadNotice, dismissLoadNotice, toast]);
  return null;
}

function Shell() {
  const { state } = useStore();
  const [view, setView] = useState<ViewId>(() => readHash() ?? "dashboard");

  useEffect(() => {
    const onHash = () => setView(readHash() ?? "dashboard");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((v: ViewId) => {
    if (window.location.hash !== `#${v}`) window.location.hash = v;
    setView(v);
    window.scrollTo({ top: 0 });
  }, []);

  const meta = NAV.find((n) => n.id === view)!;

  return (
    <>
      <Scenery />
      <DeskProvider>
        <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-[1500px] flex-col px-3 pt-4 pb-[calc(var(--taskbar-h)+84px)] sm:px-5 sm:pt-6 xl:pr-[156px] xl:pb-[calc(var(--taskbar-h)+24px)] xl:pl-[120px]">
          <header className="mb-4 flex items-center gap-3 sm:mb-5">
            <Art name={meta.art} h={46} className="h-[46px] w-auto drop-shadow-[0_4px_8px_rgb(0_40_90/0.4)]" />
            <div className="min-w-0">
              <p className="text-xs font-bold tracking-wide text-white uppercase [text-shadow:0_1px_3px_rgb(0_25_70/0.95),0_0_8px_rgb(0_40_100/0.6)]">Aero Attendance</p>
              <h1 className="truncate text-2xl font-bold text-white [text-shadow:0_2px_4px_rgb(0_25_70/0.85),0_0_14px_rgb(0_40_100/0.55)] sm:text-[1.75rem]">{meta.label}</h1>
            </div>
            {state.updatedAt && (
              <p className="glass-inset ml-auto hidden px-3 py-1.5 text-right text-xs text-ink-soft md:block">
                Saved on this device
                <br />
                {new Date(state.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              </p>
            )}
          </header>
          <main key={view} className="flex-1">
            {view === "dashboard" && <Dashboard onNavigate={navigate} />}
            {view === "upload" && <UploadSetup />}
            {view === "timetable" && <Timetable />}
            {view === "recovery" && <RecoveryPlan onNavigate={navigate} />}
            {view === "skip" && <SkipAdvisor onNavigate={navigate} />}
          </main>
        </div>
        <Taskbar view={view} onNavigate={navigate} />
      </DeskProvider>
    </>
  );
}

export default function AeroApp() {
  return (
    <StoreProvider>
      <ToastProvider>
        <SimProvider>
          <LoadNotice />
          <Shell />
        </SimProvider>
      </ToastProvider>
    </StoreProvider>
  );
}
