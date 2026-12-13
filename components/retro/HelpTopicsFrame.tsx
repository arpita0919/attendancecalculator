"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { W98Glyph } from "./W98Glyph";

/** Lets <Window> render as a Win9x group box when it sits inside a Help Topics frame. */
export const RetroContext = createContext(false);
export const useRetro = () => useContext(RetroContext);

export type HelpTab = "contents" | "index" | "find";

const TABS: { id: HelpTab; label: string }[] = [
  { id: "contents", label: "Contents" },
  { id: "index", label: "Index" },
  { id: "find", label: "Find" },
];

interface HelpTopicsFrameProps {
  title: string;
  /** What each tab holds, e.g. { contents: "Plan & checklist", … } — shown as tooltips and panel headings. */
  tabLabels: Record<HelpTab, string>;
  tab?: HelpTab;
  onTabChange?: (t: HelpTab) => void;
  hint: ReactNode;
  children: (tab: HelpTab) => ReactNode;
  onOpen: () => void;
  openLabel: string;
  onPrint?: () => void;
  onCancel: () => void;
  onHelp?: () => void;
}

/** The classic grey "Help Topics" window. */
export function HelpTopicsFrame({ title, tabLabels, tab: controlled, onTabChange, hint, children, onOpen, openLabel, onPrint, onCancel, onHelp }: HelpTopicsFrameProps) {
  const [own, setOwn] = useState<HelpTab>("contents");
  const tab = controlled ?? own;
  const setTab = (t: HelpTab) => (onTabChange ? onTabChange(t) : setOwn(t));
  const id = useId();

  return (
    <section className="w9x window-in mx-auto w-full max-w-[1180px] pb-1" aria-label={`Help Topics: ${title}`}>
      <div className="w9x-title">
        <span className="min-w-0 flex-1 truncate">Help Topics: {title}</span>
        {onHelp && (
          <button type="button" className="w98-btn w98-cap h-[22px] w-[20px] text-[13px]" onClick={onHelp} aria-label="Help tips from the cat" title="Tips">
            <span aria-hidden>?</span>
          </button>
        )}
        <button type="button" className="w98-btn w98-cap h-[22px] w-[24px]" onClick={onCancel} aria-label="Close and go to the Dashboard" title="Close">
          <W98Glyph name="close" className="h-[14px] w-[14px]" />
        </button>
      </div>

      <div role="tablist" aria-label={`${title} sections`} className="flex items-end px-3 pt-2.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${id}-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`${id}-panel`}
            aria-label={`${t.label}: ${tabLabels[t.id]}`}
            title={tabLabels[t.id]}
            className="w9x-tab"
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              const i = TABS.findIndex((x) => x.id === tab);
              if (e.key === "ArrowRight") setTab(TABS[(i + 1) % 3].id);
              if (e.key === "ArrowLeft") setTab(TABS[(i + 2) % 3].id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} className="w9x-panel mx-2 p-3 sm:p-4">
        <p className="mb-3 text-[0.8rem]">
          <b>{TABS.find((t) => t.id === tab)!.label}</b> — {tabLabels[tab]}. <span className="text-[#333]">{hint}</span>
        </p>
        <div className="w9x-sunken p-3 text-ink sm:p-4">
          <RetroContext.Provider value={true}>{children(tab)}</RetroContext.Provider>
        </div>
      </div>

      <div className="no-print flex flex-wrap justify-end gap-2 px-3 py-2.5">
        <button type="button" className="w98-btn h-[38px] w-[96px]" onClick={onOpen} aria-label={openLabel} title={openLabel}>
          <span>
            <u>O</u>pen
          </span>
        </button>
        <button type="button" className="w98-btn h-[38px] w-[96px]" onClick={onPrint ?? (() => window.print())} aria-label="Print" title="Print">
          <span>
            <u>P</u>rint...
          </span>
        </button>
        <button type="button" className="w98-btn h-[38px] w-[96px]" onClick={onCancel} aria-label="Cancel — back to the Dashboard" title="Back to Dashboard">
          <span>Cancel</span>
        </button>
      </div>
    </section>
  );
}
