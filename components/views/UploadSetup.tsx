"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { uid } from "@/lib/attendance";
import { ACCEPTED_TYPES, prepareImage, type PreparedImage } from "@/lib/image";
import { useStore } from "@/lib/store";
import type { ParsedErp, ParsedTimetable, ParseResult, TimetableSlot } from "@/lib/types";
import { GelButton } from "../aero/GelButton";
import { Art } from "../aero/Art";
import { useDesk } from "../aero/Desktop";
import { useToast } from "../aero/Toast";
import { Window } from "../aero/Window";
import { ReviewModal, type DraftSubject } from "./ReviewModal";

type Kind = "timetable" | "erp_attendance";

interface CardState {
  image: PreparedImage | null;
  status: "idle" | "reading" | "error" | "done";
  error: string | null;
}

const CARD_COPY: Record<Kind, { title: string; blurb: string }> = {
  timetable: {
    title: "Weekly timetable",
    blurb: "A screenshot or photo of your class timetable. Labs that span several periods are counted as 2–3 lectures.",
  },
  erp_attendance: {
    title: "ERP attendance page",
    blurb: "A screenshot of your college portal’s attendance table — attended and total for each subject.",
  },
};

const idle: CardState = { image: null, status: "idle", error: null };

export function UploadSetup() {
  const store = useStore();
  const { state } = store;
  const toast = useToast();
  const [cards, setCards] = useState<Record<Kind, CardState>>({ timetable: idle, erp_attendance: idle });
  const [active, setActive] = useState<Kind>("timetable");
  const [pending, setPending] = useState<{ timetable?: ParsedTimetable; erp?: ParsedErp }>({});
  const [review, setReview] = useState<{ subjects: DraftSubject[]; slots: TimetableSlot[]; notes: string[]; title: string } | null>(null);
  const desk = useDesk();
  const importRef = useRef<HTMLInputElement>(null);

  const setCard = (k: Kind, patch: Partial<CardState>) => setCards((c) => ({ ...c, [k]: { ...c[k], ...patch } }));

  const acceptFile = useCallback(async (k: Kind, file: File | null | undefined) => {
    if (!file) return;
    setActive(k);
    try {
      const image = await prepareImage(file);
      setCards((c) => ({ ...c, [k]: { image, status: "idle", error: null } }));
    } catch (e) {
      setCards((c) => ({ ...c, [k]: { ...c[k], status: "error", error: e instanceof Error ? e.message : "Couldn’t open that image." } }));
    }
  }, []);

  // Paste-from-clipboard goes to the highlighted card.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === "file" && ACCEPTED_TYPES.includes(i.type));
      if (!item) return;
      e.preventDefault();
      acceptFile(active, item.getAsFile());
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [active, acceptFile]);

  const openReview = (next: { timetable?: ParsedTimetable; erp?: ParsedErp }, title: string) => {
    const subjects: DraftSubject[] = next.erp
      ? next.erp.subjects.map((s) => ({ id: uid(), name: s.subject, attended: s.attended, total: s.total, reportedPct: s.currentPercentage }))
      : state.subjects.map((s) => ({ ...s, reportedPct: null }));
    const slots: TimetableSlot[] = next.timetable ? next.timetable.entries.map((e) => ({ ...e, id: uid() })) : state.slots;
    const notes = [next.timetable?.notes, next.erp?.notes].filter((n): n is string => !!n && n.trim().length > 0);
    setReview({ subjects, slots, notes, title });
  };

  const read = async (k: Kind) => {
    const img = cards[k].image;
    if (!img) return;
    setCard(k, { status: "reading", error: null });
    try {
      const res = await fetch("/api/parse-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: k, image: img.data, mediaType: img.mediaType }),
      });
      const json = (await res.json().catch(() => ({}))) as ParseResult & { error?: string };
      if (!res.ok || json.error) throw new Error(json.error ?? `Request failed (${res.status})`);
      setCard(k, { status: "done" });
      const next = k === "timetable" ? { ...pending, timetable: json as ParsedTimetable } : { ...pending, erp: json as ParsedErp };
      setPending(next);
      const count = k === "timetable" ? (json as ParsedTimetable).entries.length : (json as ParsedErp).subjects.length;
      toast(`Read ${count} ${k === "timetable" ? "classes" : "subjects"} — check them before saving.`, "success");
      openReview(next, "Review what was read");
    } catch (e) {
      setCard(k, { status: "error", error: e instanceof Error ? e.message : "Something went wrong." });
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5">
      <Window id="upload" title="Upload & Sync" icon={<Art name="cd-disc" h={24} />}>
        <p className="mb-4 text-sm text-ink-soft">
          Drop an image on a card, click to browse, or copy a screenshot and press <kbd className="rounded border border-sky-300 bg-white/80 px-1 text-xs font-semibold">Ctrl/⌘ V</kbd> to paste it into the
          highlighted card. You’ll always get to review and fix what was read before anything is saved.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {(["timetable", "erp_attendance"] as Kind[]).map((k) => (
            <DropCard key={k} kind={k} card={cards[k]} active={active === k} onActivate={() => setActive(k)} onFile={(f) => acceptFile(k, f)} onRead={() => read(k)} onClear={() => setCards((c) => ({ ...c, [k]: idle }))} />
          ))}
        </div>
        {(pending.timetable || pending.erp) && (
          <div className="mt-4 flex justify-end">
            <GelButton tone="silver" size="sm" onClick={() => openReview(pending, "Review what was read")}>
              Reopen last review
            </GelButton>
          </div>
        )}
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
                setPending({});
                toast("Sample semester loaded.", "success");
              }}
            >
              Load sample data
            </GelButton>
            <GelButton tone="silver" className="w-full" icon={<Art name="notepad" h={22} />} onClick={() => openReview({}, store.isEmpty ? "Enter your data" : "Edit subjects & timetable")}>
              {store.isEmpty ? "Enter data by hand" : "Edit timetable & counts"}
            </GelButton>
            <p className="text-xs text-ink-soft">No API key needed for either — the sample is a made-up semester with a few subjects below target.</p>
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

      <ReviewModal
        open={review !== null}
        title={review?.title ?? ""}
        initialSubjects={review?.subjects ?? []}
        initialSlots={review?.slots ?? []}
        notes={review?.notes ?? []}
        onClose={() => setReview(null)}
        onSave={(subjects, slots) => {
          store.replaceData(subjects, slots);
          setReview(null);
          setPending({});
          setCards({ timetable: idle, erp_attendance: idle });
          toast(`Saved ${subjects.length} subjects and ${slots.length} classes.`, "success");
        }}
      />

    </div>
  );
}

function DropCard({
  kind,
  card,
  active,
  onActivate,
  onFile,
  onRead,
  onClear,
}: {
  kind: Kind;
  card: CardState;
  active: boolean;
  onActivate: () => void;
  onFile: (f: File | undefined) => void;
  onRead: () => void;
  onClear: () => void;
}) {
  const copy = CARD_COPY[kind];
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = `file-${kind}`;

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
            <CdArt kind={kind} spinning={card.status === "reading"} size={64} />
            <p className="text-xs font-semibold text-ink-soft">{card.status === "reading" ? "Reading the disc…" : card.status === "done" ? "Read — check the review window." : "Ready to read."}</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={card.image.previewUrl} alt={`Preview of ${copy.title.toLowerCase()}`} className="max-h-48 w-full rounded-lg border border-white object-contain shadow-[0_4px_14px_rgb(0_50_100/0.25)]" />
          <p className="truncate text-xs text-ink-soft">{card.image.name}</p>
          <div className="mt-auto flex flex-wrap gap-2">
            <GelButton tone="emerald" onClick={onRead} disabled={card.status === "reading"} icon={<Art name="cd-disc" h={20} className={card.status === "reading" ? "cd-spin" : ""} />}>
              {card.status === "reading" ? "Reading…" : card.status === "done" ? "Read again" : "Read with AI"}
            </GelButton>
            <GelButton tone="silver" onClick={onClear} disabled={card.status === "reading"}>
              Remove
            </GelButton>
          </div>
        </div>
      ) : (
        <label htmlFor={inputId} className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg px-2 py-4 text-center">
          <CdArt kind={kind} spinning={false} size={120} />
          <span className="font-semibold">Drop image here</span>
          <span className="max-w-[18rem] text-xs text-ink-soft">{copy.blurb}</span>
          <span className="gel gel-sm gel-silver">
            <span>Browse…</span>
          </span>
        </label>
      )}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPTED_TYPES.join(",")}
        className="sr-only"
        onFocus={onActivate}
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {card.status === "error" && card.error && (
        <p role="alert" className="mt-3 rounded-lg border border-[#ffc9a8] bg-[#fff3ea]/90 p-2 text-xs font-semibold text-[#a83a18]">
          {card.error}
        </p>
      )}
    </div>
  );
}

/** Jewel case + disc for the timetable, the glossy CD + music note for the ERP sheet. Discs spin while parsing. */
function CdArt({ kind, spinning, size }: { kind: Kind; spinning: boolean; size: number }) {
  if (kind === "erp_attendance") return <Art name="cd-music-note" h={size} className={spinning ? "cd-spin" : ""} />;
  return (
    <span className="relative inline-flex items-center" style={{ height: size, marginRight: Math.round(size * 0.45) }}>
      <Art name="jewel-case" h={size} />
      <Art name="cd-disc" h={Math.round(size * 0.78)} className={`absolute -right-[38%] drop-shadow-[0_3px_6px_rgb(0_40_90/0.35)] ${spinning ? "cd-spin" : ""}`} />
    </span>
  );
}
