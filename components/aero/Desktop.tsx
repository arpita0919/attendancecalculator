"use client";

import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { startOfToday } from "@/lib/attendance";
import { backupFileName, backupJSON, importNeedsConfirm, parseBackup, type Backup } from "@/lib/backup";
import { useStore } from "@/lib/store";
import { getStreak, resetStreak, restoreStreak, useStreak } from "@/lib/streak";
import { buildTips } from "@/lib/tips";
import { WindowDialog } from "../retro/WindowDialog";
import { ConfirmRestoreBackup } from "../views/ConfirmRestoreBackup";
import { Art } from "./Art";
import { useToast } from "./Toast";

/* ───────── drag payload shared by draggable classes / holidays ───────── */

export const DRAG_TYPE = "application/x-aero-item";
export type DragItem = { kind: "slot"; id: string; label: string } | { kind: "holiday"; id: string; label: string };

export function dragProps(item: DragItem) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
      e.dataTransfer.effectAllowed = "move";
    },
    title: `${item.label} — drag to the Recycle Bin to delete`,
  };
}

/* ───────── desk context: reset dialog, JSON backup, mascot tips ───────── */

interface Desk {
  openReset: () => void;
  toggleTips: () => void;
  /** Downloads the timetable, attendance, settings and streak as a JSON file. */
  exportBackup: () => void;
  /** Opens a file picker for a backup; asks before it replaces real data. */
  importBackup: () => void;
}
const DeskCtx = createContext<Desk>({ openReset: () => {}, toggleTips: () => {}, exportBackup: () => {}, importBackup: () => {} });
export const useDesk = () => useContext(DeskCtx);

export function DeskProvider({ children }: { children: ReactNode }) {
  const [resetOpen, setResetOpen] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);
  const [pending, setPending] = useState<Backup | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const store = useStore();
  const toast = useToast();

  // Read through a ref so the desk object stays stable while the data changes underneath it.
  const stateRef = useRef(store.state);
  useEffect(() => {
    stateRef.current = store.state;
  }, [store.state]);

  const desk = useMemo<Desk>(
    () => ({
      openReset: () => setResetOpen(true),
      toggleTips: () => setTipsOpen((o) => !o),
      exportBackup: () => {
        const blob = new Blob([backupJSON(stateRef.current, getStreak())], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = backupFileName();
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast("Backup saved. Keep the file somewhere safe (cloud drive, email to yourself).", "success");
      },
      importBackup: () => importRef.current?.click(),
    }),
    [toast],
  );

  const restore = (backup: Backup) => {
    store.restore(backup.state);
    if (backup.streak) restoreStreak(backup.streak);
    setPending(null);
    toast("Backup restored.", "success");
  };

  return (
    <DeskCtx.Provider value={desk}>
      {children}
      <input
        ref={importRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          let backup: Backup;
          try {
            backup = parseBackup(await f.text());
          } catch {
            toast("That file isn’t a valid attendance backup.", "error");
            return;
          }
          if (importNeedsConfirm(stateRef.current)) setPending(backup);
          else restore(backup);
        }}
      />
      {pending && <ConfirmRestoreBackup current={store.state} backup={pending} onConfirm={() => restore(pending)} onCancel={() => setPending(null)} />}
      <RecycleBin onClick={() => setResetOpen(true)} />
      <Mascot open={tipsOpen} onToggle={() => setTipsOpen((o) => !o)} />
      <WindowDialog
        open={resetOpen}
        okLabel="OK — empty the Recycle Bin and clear all data"
        onClose={() => setResetOpen(false)}
        onOk={() => {
          store.reset();
          resetStreak();
          setResetOpen(false);
          toast("Recycle Bin emptied — all data cleared from this device.");
        }}
      >
        <b>Empty the Recycle Bin?</b>
        <br />
        This clears your timetable, attendance, holidays, target and streak from this browser.
      </WindowDialog>
    </DeskCtx.Provider>
  );
}

/* ───────── wallpaper, bubbles ───────── */

function rand(seed: number) {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}
const BUBBLES = Array.from({ length: 14 }, (_, i) => ({
  left: `${(rand(i + 1) * 96).toFixed(1)}%`,
  size: 20 + Math.round(rand(i + 40) * 64),
  dur: `${(16 + rand(i + 80) * 18).toFixed(1)}s`,
  delay: `${(-rand(i + 120) * 30).toFixed(1)}s`,
  sway: `${Math.round((rand(i + 160) - 0.5) * 120)}px`,
  restTop: `${Math.round(10 + rand(i + 200) * 60)}%`,
}));

function SceneryImpl() {
  return (
    <div className="aero-scene" aria-hidden="true">
      {BUBBLES.map((b, i) => (
        <span
          key={i}
          className="aero-bubble"
          style={{
            left: b.left,
            width: b.size,
            height: b.size,
            ["--dur" as string]: b.dur,
            ["--delay" as string]: b.delay,
            ["--sway" as string]: b.sway,
            ["--rest-top" as string]: b.restTop,
          }}
        />
      ))}
    </div>
  );
}
export const Scenery = memo(SceneryImpl);

/* ───────── recycle bin ───────── */

function RecycleBin({ onClick }: { onClick: () => void }) {
  const { setSlots, state, updateSettings } = useStore();
  const toast = useToast();
  const [over, setOver] = useState(false);

  return (
    <button
      type="button"
      className="desk-icon fixed bottom-[calc(var(--taskbar-h)+14px)] left-3 z-30 hidden w-[96px] xl:flex"
      data-over={over}
      onClick={onClick}
      aria-label="Recycle Bin — drop classes or holidays here to delete them; click to clear all data"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const raw = e.dataTransfer.getData(DRAG_TYPE);
        if (!raw) return;
        e.preventDefault();
        try {
          const item = JSON.parse(raw) as DragItem;
          if (item.kind === "slot") setSlots((l) => l.filter((s) => s.id !== item.id));
          else updateSettings({ holidays: state.settings.holidays.filter((h) => h !== item.id) });
          toast(`${item.label} moved to the Recycle Bin.`);
        } catch {
          /* not ours */
        }
      }}
    >
      <Art name="recycle-bin-mesh" h={over ? 82 : 74} className="transition-[height] drop-shadow-[0_6px_10px_rgb(0_30_60/0.45)]" />
      <span>Recycle Bin</span>
    </button>
  );
}

/* ───────── blue cat assistant ───────── */

function Mascot({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { state } = useStore();
  const streak = useStreak();
  const [i, setI] = useState(0);
  const tips = useMemo(() => buildTips(state, streak, startOfToday()), [state, streak]);
  const tip = tips[i % tips.length];

  return (
    <div className="fixed right-2 bottom-[calc(var(--taskbar-h)+8px)] z-30 flex flex-col items-end sm:right-4">
      {open && (
        <div role="status" className="glass toast-in mb-2 w-[min(300px,calc(100vw-32px))] p-3 text-sm" style={{ borderRadius: 16 }}>
          <p className="leading-snug">{tip}</p>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-faint tabular-nums">
              Tip {(i % tips.length) + 1} / {tips.length}
            </span>
            <span className="flex gap-1.5">
              <button type="button" className="gel gel-sm gel-silver" onClick={() => setI((n) => n + 1)}>
                <span>Next tip</span>
              </button>
              <button type="button" className="gel gel-sm" onClick={onToggle}>
                <span>Thanks!</span>
              </button>
            </span>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          if (!open) setI((n) => n + 1);
          onToggle();
        }}
        aria-expanded={open}
        aria-label={open ? "Hide the cat's tips" : "Ask the cat for bunk and streak tips"}
        className="mascot rounded-full"
      >
        <Art name="blue-cat" h={88} className="h-[64px] w-auto drop-shadow-[0_8px_12px_rgb(0_40_90/0.45)] sm:h-[88px]" />
      </button>
    </div>
  );
}
