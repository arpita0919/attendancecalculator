"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { uid } from "@/lib/attendance";
import { ownClassCount, ownSubjects as ownSubjectsOf, planTimetableSave, withoutOrphans, type SavePlan } from "@/lib/dataMerge";
import type { ErpParse } from "@/lib/erpOcr";
import { isImageFile, prepareForOcr, type OcrImage } from "@/lib/image";
import type { OcrProgress } from "@/lib/ocr";
import type { TimetableSlot } from "@/lib/types";
import { useStore } from "@/lib/store";
import { GelButton } from "../aero/GelButton";
import { Art } from "../aero/Art";
import { useDesk } from "../aero/Desktop";
import { useToast } from "../aero/Toast";
import { Window } from "../aero/Window";
import { ConfirmReplaceTimetable } from "./ConfirmReplaceTimetable";
import { DroppedSubjects } from "./DroppedSubjects";
import { ReviewModal, type DraftSubject } from "./ReviewModal";
import type { ScannedTimetable } from "./ScanTimetable";

// The review windows (and the parsers + tesseract.js behind them) only download when used.
const ScanTimetable = dynamic(() => import("./ScanTimetable").then((m) => m.ScanTimetable));
const ErpReview = dynamic(() => import("./ErpReview").then((m) => m.ErpReview));

type Kind = "timetable" | "erp_attendance";

/** Toast text for a timetable save, given the final subject and class counts. */
type SaveMessage = (subjects: number, classes: number) => string;

interface CardState {
  image: OcrImage | null;
  status: "idle" | "preparing" | "scanning" | "error" | "done";
  progress: OcrProgress | null;
  error: string | null;
  /** The scan found (almost) nothing: offer a retry tip and manual entry. */
  empty: boolean;
}

const CARD_COPY: Record<Kind, { title: string; blurb: string; empty: string }> = {
  timetable: {
    title: "Weekly timetable",
    blurb: "A screenshot or photo of your class timetable. Lab blocks spanning several periods count as 2–3 lectures.",
    empty: "Couldn’t make out a timetable. Try a straighter, brighter photo with the whole grid in frame — or a screenshot.",
  },
  erp_attendance: {
    title: "ERP attendance page",
    blurb: "A screenshot of your college portal’s attendance table — lectures attended and delivered for each course.",
    empty: "Couldn’t find an attendance table. Try a sharper screenshot that includes the column headings.",
  },
};

const idle: CardState = { image: null, status: "idle", progress: null, error: null, empty: false };

export function UploadSetup() {
  const store = useStore();
  const { state } = store;
  const toast = useToast();
  const [cards, setCards] = useState<Record<Kind, CardState>>({ timetable: idle, erp_attendance: idle });
  const [active, setActive] = useState<Kind>("timetable");
  const [timetable, setTimetable] = useState<{ scan: ScannedTimetable | null; open: boolean }>({ scan: null, open: false });
  const [erp, setErp] = useState<{ parse: ErpParse; preview: string; open: boolean } | null>(null);
  const [review, setReview] = useState<{ subjects: DraftSubject[]; title: string } | null>(null);
  /** A timetable save waiting on "Remove" / "Keep" for subjects it dropped. */
  const [pending, setPending] = useState<{ plan: SavePlan; message: SaveMessage } | null>(null);
  /** A scanned timetable waiting for "Are you sure?" before it replaces the user's classes. */
  const [confirmScan, setConfirmScan] = useState<Omit<TimetableSlot, "id">[] | null>(null);
  const jobs = useRef<Partial<Record<Kind, { cancel: () => void }>>>({});
  /** The scan that currently owns each card; a second click while one runs is ignored. */
  const running = useRef<Partial<Record<Kind, symbol>>>({});
  const desk = useDesk();
  const importRef = useRef<HTMLInputElement>(null);

  const setCard = (k: Kind, patch: Partial<CardState>) => setCards((c) => ({ ...c, [k]: { ...c[k], ...patch } }));

  // Stop any running scan when leaving the screen.
  useEffect(() => {
    const running = jobs.current;
    return () => Object.values(running).forEach((j) => j?.cancel());
  }, []);

  const acceptFile = useCallback(async (k: Kind, file: File | null | undefined) => {
    if (!file) return;
    setActive(k);
    jobs.current[k]?.cancel();
    delete jobs.current[k];
    delete running.current[k];
    if (!isImageFile(file)) {
      setCards((c) => ({ ...c, [k]: { ...idle, status: "error", error: "That isn’t an image. Use a screenshot or photo (PNG, JPG…)." } }));
      return;
    }
    setCards((c) => ({ ...c, [k]: { ...idle, status: "preparing" } }));
    try {
      const image = await prepareForOcr(file);
      setCards((c) => ({ ...c, [k]: { ...idle, image } }));
    } catch (e) {
      setCards((c) => ({ ...c, [k]: { ...idle, status: "error", error: e instanceof Error ? e.message : "Couldn’t open that image." } }));
    }
  }, []);

  // Paste-from-clipboard goes to the highlighted card.
  const anyModal = timetable.open || !!erp?.open || review !== null || pending !== null;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (anyModal) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file" && i.type.startsWith("image/"));
      if (!item) return;
      e.preventDefault();
      void acceptFile(active, item.getAsFile());
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [active, acceptFile, anyModal]);

  const ownSubjects = ownSubjectsOf(state);

  /** Writes a planned timetable save; asks first when it drops subjects that had classes. */
  const commitTimetable = (plan: SavePlan, message: SaveMessage) => {
    if (plan.orphans.length) setPending({ plan, message });
    else finishTimetable(plan, plan.subjects, message);
  };
  const finishTimetable = (plan: SavePlan, subjects: SavePlan["subjects"], message: SaveMessage) => {
    store.replaceData(subjects, plan.slots);
    setPending(null);
    const text = message(subjects.length, plan.slots.length);
    toast(plan.sampleCleared ? `${text} Sample data cleared.` : text, "success");
  };

  /** Saves a scanned timetable: keeps attendance counts, adds new subjects at 0/0, clears any sample data. */
  const saveScan = (entries: Omit<TimetableSlot, "id">[]) => {
    const plan = planTimetableSave(state, null, entries.map((e) => ({ ...e, id: uid() })));
    setConfirmScan(null);
    setTimetable({ scan: null, open: false });
    setCards((c) => ({ ...c, timetable: idle }));
    commitTimetable(plan, (_, n) => `Saved ${n} ${n === 1 ? "class" : "classes"} from your timetable.`);
  };

  const openManual = () =>
    setReview({ subjects: state.subjects.map((s) => ({ ...s, reportedPct: null })), title: store.isEmpty ? "Enter your data" : "Edit subjects & timetable" });

  /** Runs Tesseract in the browser on the card's image, then the matching parser. No server involved. */
  const scan = async (k: Kind) => {
    const img = cards[k].image;
    if (!img || running.current[k]) return;
    const token = Symbol(k);
    running.current[k] = token;
    // Cancelled (or replaced) while the scanner code was still downloading.
    const stale = () => running.current[k] !== token;
    setCard(k, { status: "scanning", progress: { value: 0, label: "Starting the scanner…" }, error: null, empty: false });
    try {
      const { OcrCancelled } = await import("@/lib/ocr");
      if (k === "timetable") {
        // Colour-coded grids are read cell by cell; anything else falls back to whole-page OCR.
        const { scanTimetable } = await import("@/lib/timetableScan");
        if (stale()) return;
        const job = scanTimetable(img, state.subjects.map((s) => s.name), (progress) => setCard(k, { progress }));
        jobs.current[k] = job;
        let result;
        try {
          result = await job.promise;
        } catch (e) {
          if (e instanceof OcrCancelled) return;
          throw e;
        }
        if (result.kind === "grid") {
          setCard(k, { status: "done", progress: null });
          setTimetable({ scan: { kind: "grid", scan: result.scan, examples: result.examples, preview: img.previewUrl }, open: true });
          toast(`Found ${result.scan.groups.length} colours — tell me which subject each one is.`, "success");
          return;
        }
        const draft = result.draft;
        if (draft.nearlyEmpty) return setCard(k, { status: "error", error: CARD_COPY[k].empty, empty: true, progress: null });
        setCard(k, { status: "done", progress: null });
        setTimetable({ scan: { kind: "words", periods: draft.periods, rows: draft.rows, preview: img.previewUrl, text: result.text }, open: true });
        toast(`Read ${draft.filled} classes${draft.flagged ? ` — ${draft.flagged} to check` : ""}.`, "success");
      } else {
        const { recognizeImage } = await import("@/lib/ocr");
        if (stale()) return;
        const job = recognizeImage(img.canvas, (progress) => setCard(k, { progress }), { mode: "block" });
        jobs.current[k] = job;
        let result;
        try {
          result = await job.promise;
        } catch (e) {
          if (e instanceof OcrCancelled) return;
          throw e;
        }
        const { parseErpOcr } = await import("@/lib/erpOcr");
        const parse = parseErpOcr(result.words);
        if (parse.nearlyEmpty || parse.rows.length === 0) return setCard(k, { status: "error", error: CARD_COPY[k].empty, empty: true, progress: null });
        setCard(k, { status: "done", progress: null });
        setErp({ parse, preview: img.previewUrl, open: true });
        toast(`Read ${parse.rows.length} courses — check them before saving.`, "success");
      }
    } catch (e) {
      if (stale()) return;
      console.error("Scan failed", e);
      setCard(k, { status: "error", error: "The scanner couldn’t run in this browser. Try again, or enter your data by hand.", empty: true, progress: null });
    } finally {
      if (!stale()) {
        delete jobs.current[k];
        delete running.current[k];
      }
    }
  };

  const cancel = (k: Kind) => {
    jobs.current[k]?.cancel();
    delete jobs.current[k];
    delete running.current[k];
    setCard(k, { status: "idle", progress: null });
  };

  const reopen = (k: Kind) => (k === "timetable" ? setTimetable((t) => ({ ...t, open: true })) : setErp((e) => (e ? { ...e, open: true } : e)));
  const hasResult = (k: Kind) => (k === "timetable" ? !!timetable.scan : !!erp);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5">
      <Window id="upload" title="Upload & Sync" icon={<Art name="cd-disc" h={24} />}>
        <p className="mb-4 text-sm text-ink-soft">
          Drop an image on a card, click to browse, or copy a screenshot and press <kbd className="rounded border border-sky-300 bg-white/80 px-1 text-xs font-semibold">Ctrl/⌘ V</kbd> to paste it into the
          highlighted card. Images are read <strong className="text-ink">on this device</strong> — nothing is uploaded — and you review everything before it’s saved.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {(["timetable", "erp_attendance"] as Kind[]).map((k) => (
            <DropCard
              key={k}
              kind={k}
              card={cards[k]}
              active={active === k}
              hasResult={hasResult(k)}
              onActivate={() => setActive(k)}
              onFile={(f) => acceptFile(k, f)}
              onScan={() => scan(k)}
              onCancel={() => cancel(k)}
              onReopen={() => reopen(k)}
              onManual={openManual}
              onClear={() => {
                jobs.current[k]?.cancel();
                setCards((c) => ({ ...c, [k]: idle }));
                if (k === "timetable") setTimetable({ scan: null, open: false });
                else setErp(null);
              }}
            />
          ))}
        </div>
      </Window>

      <div className="space-y-4 lg:space-y-5">
        <Window id="quick" title="Quick start" icon={<Art name="star" h={24} />}>
          <div className="space-y-2.5">
            <GelButton
              tone="emerald"
              className="w-full"
              icon={<Art name="star" h={20} />}
              onClick={() => {
                store.loadSample();
                toast("Sample semester loaded.", "success");
              }}
            >
              Load sample data
            </GelButton>
            <GelButton tone="silver" className="w-full" icon={<Art name="notepad" h={22} />} onClick={openManual}>
              {store.isEmpty ? "Enter data by hand" : "Edit timetable & counts"}
            </GelButton>
            <GelButton tone="silver" className="w-full" icon={<Art name="flip-phone" h={22} />} onClick={() => setTimetable({ scan: null, open: true })}>
              Take a timetable photo
            </GelButton>
            {store.hasSample && (
              <GelButton
                tone="silver"
                className="w-full"
                icon={<Art name="recycle-bin-pixel" h={20} />}
                onClick={() => {
                  store.clearSample();
                  toast("Sample data cleared.", "success");
                }}
              >
                Clear sample data
              </GelButton>
            )}
            <p className="text-xs text-ink-soft">
              Everything here runs in your browser — no account, no key. The sample is a made-up semester with a few subjects below target; it’s cleared automatically when you
              save your own timetable or attendance.
            </p>
          </div>
        </Window>

        <Window id="backup" title="JSON backup" icon={<Art name="nokia" h={26} />}>
          <p className="mb-3 text-sm text-ink-soft">Your data lives in this browser. Export a copy to move it to another device.</p>
          <div className="flex flex-wrap gap-2">
            <GelButton size="sm" icon={<Art name="nokia" h={24} />} onClick={store.exportJSON} disabled={store.isEmpty}>
              Export JSON
            </GelButton>
            <GelButton size="sm" tone="silver" icon={<Art name="flip-phone" h={24} />} onClick={() => importRef.current?.click()}>
              Import JSON
            </GelButton>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  await store.importJSON(f);
                  toast("Backup restored.", "success");
                } catch {
                  toast("That file isn’t a valid attendance backup.", "error");
                }
              }}
            />
          </div>
          {!store.isEmpty && (
            <button type="button" className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-[#c8411f] underline-offset-2 hover:underline" onClick={desk.openReset}>
              <Art name="recycle-bin-pixel" h={18} /> Empty the Recycle Bin (clear all data)…
            </button>
          )}
        </Window>
      </div>

      {timetable.open && (
        <ScanTimetable
          initial={timetable.scan ?? undefined}
          knownSubjects={ownSubjects.map((s) => s.name)}
          existingClassCount={state.slots.length}
          saturdayIsWorking={state.settings.saturdayIsWorking}
          onClose={() => setTimetable((t) => ({ ...t, open: false }))}
          onManual={() => {
            setTimetable((t) => ({ ...t, open: false }));
            openManual();
          }}
          onSave={(entries) => {
            // Ask first if this would replace classes the user added; replacing the sample needs no warning.
            if (ownClassCount(state.slots) > 0) setConfirmScan(entries);
            else saveScan(entries);
          }}
        />
      )}

      {confirmScan && (
        <ConfirmReplaceTimetable current={ownClassCount(state.slots)} incoming={confirmScan.length} onConfirm={() => saveScan(confirmScan)} onCancel={() => setConfirmScan(null)} />
      )}

      {erp?.open && (
        <ErpReview
          parse={erp.parse}
          preview={erp.preview}
          subjects={ownSubjects}
          onClose={() => setErp((e) => (e ? { ...e, open: false } : e))}
          onRescan={() => {
            setErp(null);
            setCards((c) => ({ ...c, erp_attendance: idle }));
            setActive("erp_attendance");
          }}
          onSave={async (decisions) => {
            const { importErp } = await import("@/lib/erpOcr");
            const result = importErp(state.subjects, state.slots, decisions);
            store.replaceData(result.subjects, result.slots);
            setErp(null);
            setCards((c) => ({ ...c, erp_attendance: idle }));
            const added = decisions.filter((d) => !d.subjectId).length;
            toast(
              `Updated attendance for ${decisions.length - added} subjects${added ? `, added ${added} new` : ""}.${result.sampleCleared ? " Sample data cleared." : ""}`,
              "success",
            );
          }}
        />
      )}

      <ReviewModal
        open={review !== null}
        title={review?.title ?? ""}
        initialSubjects={review?.subjects ?? []}
        initialSlots={state.slots}
        notes={[]}
        onClose={() => setReview(null)}
        onSave={(subjects, slots) => {
          const plan = planTimetableSave(state, subjects, slots);
          setReview(null);
          commitTimetable(plan, (subjectCount, n) => `Saved ${subjectCount} ${subjectCount === 1 ? "subject" : "subjects"} and ${n} ${n === 1 ? "class" : "classes"}.`);
        }}
      />

      {pending && (
        <DroppedSubjects
          subjects={pending.plan.orphans}
          onRemove={() => finishTimetable(pending.plan, withoutOrphans(pending.plan), pending.message)}
          onKeep={() => finishTimetable(pending.plan, pending.plan.subjects, pending.message)}
        />
      )}
    </div>
  );
}

function DropCard({
  kind,
  card,
  active,
  hasResult,
  onActivate,
  onFile,
  onScan,
  onCancel,
  onReopen,
  onManual,
  onClear,
}: {
  kind: Kind;
  card: CardState;
  active: boolean;
  hasResult: boolean;
  onActivate: () => void;
  onFile: (f: File | undefined) => void;
  onScan: () => void;
  onCancel: () => void;
  onReopen: () => void;
  onManual: () => void;
  onClear: () => void;
}) {
  const copy = CARD_COPY[kind];
  const [dragging, setDragging] = useState(false);
  const inputId = `file-${kind}`;
  const scanning = card.status === "scanning";

  return (
    <div
      className="dropzone relative flex min-h-[300px] flex-col rounded-[var(--radius-card)] p-4"
      data-active={active}
      data-dragging={dragging}
      onClick={onActivate}
      onDragEnter={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        onFile(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="mb-3 flex items-center gap-2.5">
        <div className="min-w-0">
          <h3 className="font-semibold">{copy.title}</h3>
          {active && <p className="text-[0.7rem] font-semibold text-[#0784bd]">Paste target</p>}
        </div>
      </div>

      {card.image ? (
        <div className="flex flex-1 flex-col gap-3">
          <div className="flex items-center gap-3">
            <CdArt kind={kind} spinning={scanning} size={64} />
            <p className="text-xs font-semibold text-ink-soft">{scanning ? "Reading the disc…" : card.status === "done" ? "Read — check the review window." : "Ready to scan."}</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={card.image.previewUrl} alt={`Preview of ${copy.title.toLowerCase()}`} className="max-h-48 w-full rounded-lg border border-white object-contain shadow-[0_4px_14px_rgb(0_50_100/0.25)]" />
          <p className="truncate text-xs text-ink-soft">{card.image.name}</p>
          {scanning && card.progress && (
            <div aria-live="polite">
              <div
                className="tube"
                role="progressbar"
                aria-label={`Scanning ${copy.title.toLowerCase()}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(card.progress.value * 100)}
                aria-valuetext={card.progress.label}
              >
                <div className="tube-liquid" style={{ width: `${Math.max(4, card.progress.value * 100)}%` }} />
              </div>
              <div className="mt-1.5 flex justify-between text-xs">
                <span className="font-semibold">{card.progress.label}</span>
                <span className="tabular-nums text-ink-soft">{Math.round(card.progress.value * 100)}%</span>
              </div>
            </div>
          )}
          <div className="mt-auto flex flex-wrap gap-2">
            {scanning ? (
              <GelButton tone="silver" onClick={onCancel}>
                Cancel
              </GelButton>
            ) : card.status === "done" && hasResult ? (
              <GelButton tone="emerald" onClick={onReopen} icon={<Art name="cd-disc" h={20} />}>
                Open review
              </GelButton>
            ) : (
              <GelButton tone="emerald" onClick={onScan} icon={<Art name="cd-disc" h={20} />}>
                Scan image
              </GelButton>
            )}
            <GelButton tone="silver" onClick={onClear} disabled={scanning}>
              Remove
            </GelButton>
          </div>
        </div>
      ) : (
        <label htmlFor={inputId} className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg px-2 py-4 text-center">
          <CdArt kind={kind} spinning={card.status === "preparing"} size={120} />
          <span className="font-semibold">{card.status === "preparing" ? "Opening image…" : "Drop image here"}</span>
          <span className="max-w-[18rem] text-xs text-ink-soft">{copy.blurb}</span>
          <span className="gel gel-sm gel-silver">
            <span>Browse…</span>
          </span>
        </label>
      )}
      <input
        id={inputId}
        type="file"
        accept="image/*"
        className="sr-only"
        onFocus={onActivate}
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {card.status === "error" && card.error && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-[#ffc9a8] bg-[#fff3ea]/90 p-2 text-xs font-semibold text-[#a83a18]">
          {card.empty && <Art name="purrr-cat" h={28} />}
          <div>
            <p>{card.error}</p>
            {card.empty && (
              <button type="button" className="mt-1 text-[#0784bd] underline underline-offset-2" onClick={onManual}>
                Enter it by hand instead
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Jewel case + disc for the timetable, the glossy CD + music note for the ERP sheet. Discs spin while scanning. */
function CdArt({ kind, spinning, size }: { kind: Kind; spinning: boolean; size: number }) {
  if (kind === "erp_attendance") return <Art name="cd-music-note" h={size} className={spinning ? "cd-spin" : ""} />;
  return (
    <span className="relative inline-flex items-center" style={{ height: size, marginRight: Math.round(size * 0.45) }}>
      <Art name="jewel-case" h={size} />
      <Art name="cd-disc" h={Math.round(size * 0.78)} className={`absolute -right-[38%] drop-shadow-[0_3px_6px_rgb(0_40_90/0.35)] ${spinning ? "cd-spin" : ""}`} />
    </span>
  );
}
