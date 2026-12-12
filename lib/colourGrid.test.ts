import { describe, expect, it } from "vitest";
import { applyColourMapping, assembleGridScan, type ColourGridScan, type GridScanInput, type GroupChoice, type ScannedCell } from "./colourGrid";
import type { RGB } from "./gridColour";
import { draftToSlots } from "./timetableOcr";
import realReads from "./__fixtures__/colour-grid.cell-reads.json";

/**
 * Real per-cell Tesseract reads (single-line mode, 3× crops, 1× retry under 50%)
 * of the colour-coded timetable: header "1 09:00-09:50"…, labels "Monday"…,
 * and cells such as "EMI" (8%), "(013" (55%) and "oS" (65%) next to clean ones.
 */
const input = (knownSubjects: string[] = []): GridScanInput => ({ ...(realReads as Omit<GridScanInput, "knownSubjects">), knownSubjects });
const acceptGuesses = (scan: ColourGridScan): Record<number, GroupChoice> => Object.fromEntries(scan.groups.map((g) => [g.id, { subject: g.guess, perCell: false }]));
const grid = (d: ReturnType<typeof applyColourMapping>) => Object.fromEntries(d.rows.map((r) => [r.day, r.cells.map((c) => c.subject)]));

describe("assembleGridScan (real OCR reads)", () => {
  const scan = assembleGridScan(input())!;

  it("reads the periods from the header row and leaves the lunch column out", () => {
    expect(scan.layout).toBe("days-as-rows");
    expect(scan.periods.map((p) => `${p.label} ${p.startTime}-${p.endTime}`)).toEqual([
      "1 09:00-09:50",
      "2 09:50-10:40",
      "3 10:50-11:40",
      "4 11:40-12:30",
      "5 13:20-14:10",
      "6 14:10-15:00",
      "7 15:10-16:00",
      "8 16:00-16:50",
    ]);
    expect(scan.days.map((d) => d.day)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  });

  it("makes one group per colour, with the OCR's best guess pre-filled", () => {
    const guesses = scan.groups.map((g) => g.guess);
    expect(guesses.slice(0, 7)).toEqual(["DBMS", "DS", "EM-III", "OS", "SPC", "COA", "Eng Comm"]);
    expect(guesses).toEqual(expect.arrayContaining(["DS Lab", "SPC Lab", "COA Lab", "OS Lab", "Mentoring"]));
    // Shaky single reads are outvoted by the rest of their colour: "EMI" (8%) → EM-III, "(013" → OS.
    expect(scan.groups.find((g) => g.guess === "EM-III")).toMatchObject({ count: 5, confident: true });
    expect(scan.groups.find((g) => g.guess === "OS")).toMatchObject({ count: 5, confident: true });
  });

  it("uses a plain cell, not a split one, as each colour's example", () => {
    const dbms = scan.groups.find((g) => g.guess === "DBMS")!;
    const cell = (realReads as { cells: { row: number; col: number; colour: { kind: string } }[] }).cells.find((c) => c.row === dbms.example.row && c.col === dbms.example.col)!;
    expect(cell.colour.kind).toBe("plain");
  });

  it("pre-fills a non-class (Library) as blank", () => {
    expect(scan.groups.find((g) => g.reads.includes("Library"))).toMatchObject({ guess: "", colour: null });
  });

  it("snaps to the user's subjects when they have them (codes and shortenings)", () => {
    const named = assembleGridScan(
      input(["Structured Programming Concepts", "Data Structures", "Computer Organisation & Architecture", "Engineering Mathematics III", "Database Management Systems", "Operating Systems", "Data Structures Lab", "English Communication"]),
    )!;
    const guesses = named.groups.map((g) => g.guess);
    expect(guesses).toEqual(
      expect.arrayContaining(["Structured Programming Concepts", "Data Structures", "Engineering Mathematics III", "Operating Systems", "English Communication", "Data Structures Lab", "Operating Systems Lab"]),
    );
  });
});

describe("applyColourMapping", () => {
  const scan = assembleGridScan(input())!;

  it("fills every cell from the colour → subject answers", () => {
    const d = applyColourMapping(scan, acceptGuesses(scan));
    expect(grid(d)).toEqual({
      Mon: ["SPC", "DS", "COA", "EM-III", "DS Lab", "DS Lab", "DS Lab", ""],
      Tue: ["DS", "SPC", "OS", "COA", "DBMS", "OS", "SPC Lab", "SPC Lab"],
      Wed: ["EM-III", "COA", "DBMS", "OS", "COA Lab", "COA Lab", "DS", ""],
      Thu: ["OS", "SPC", "EM-III", "DBMS", "OS Lab", "OS Lab", "OS Lab", "Mentoring"],
      Fri: ["COA", "OS", "SPC", "DS", "EM-III", "DBMS", "", ""],
      Sat: ["DBMS", "EM-III", "Eng Comm", "Eng Comm", "", "", "", ""],
    });
  });

  it("flags split cells with both subjects", () => {
    const d = applyColourMapping(scan, acceptGuesses(scan));
    const tue = d.rows.find((r) => r.day === "Tue")!.cells[2];
    expect(tue).toMatchObject({ subject: "OS", alt: "DBMS", flag: "low" });
  });

  it("joins merged and same-colour neighbours into multi-period classes", () => {
    const slots = draftToSlots(applyColourMapping(scan, acceptGuesses(scan)));
    expect(slots.filter((s) => s.lectureWeight > 1)).toEqual([
      { day: "Mon", subject: "DS Lab", startTime: "13:20", endTime: "16:00", lectureWeight: 3 },
      { day: "Tue", subject: "SPC Lab", startTime: "15:10", endTime: "16:50", lectureWeight: 2 },
      { day: "Wed", subject: "COA Lab", startTime: "13:20", endTime: "15:00", lectureWeight: 2 },
      { day: "Thu", subject: "OS Lab", startTime: "13:20", endTime: "16:00", lectureWeight: 3 },
      { day: "Sat", subject: "Eng Comm", startTime: "10:50", endTime: "12:30", lectureWeight: 2 },
    ]);
  });

  it("renaming one colour renames every cell of that colour", () => {
    const choices = acceptGuesses(scan);
    const emGroup = scan.groups.find((g) => g.guess === "EM-III")!.id;
    choices[emGroup] = { subject: "Engineering Maths", perCell: false };
    const d = applyColourMapping(scan, choices);
    expect(d.rows.flatMap((r) => r.cells).filter((c) => c.subject === "Engineering Maths")).toHaveLength(5);
  });

  it("a colour mapped to nothing empties those cells", () => {
    const choices = acceptGuesses(scan);
    choices[scan.groups.find((g) => g.guess === "Mentoring")!.id] = { subject: "", perCell: false };
    expect(grid(applyColourMapping(scan, choices)).Thu[7]).toBe("");
  });
});

describe("shared colours and other layouts (synthetic reads)", () => {
  const pink: RGB = [255, 214, 231];
  const blue: RGB = [207, 232, 255];
  const c = (row: number, col: number, colour: RGB, text: string, confidence = 95, span = 1): ScannedCell => ({ row, col, span, colour: { kind: "plain", colour }, reads: [{ text, confidence }, null] });
  const base: GridScanInput = {
    rows: 3,
    cols: 4,
    header: ["", "1 9:00-10:00", "2 10:00-11:00", "3 11:00-12:00"],
    labels: ["", "Mon", "Tue"],
    cells: [c(1, 1, pink, "DS"), c(1, 2, blue, "OS"), c(1, 3, pink, "DS"), c(2, 1, pink, "OS"), c(2, 2, blue, "OS"), c(2, 3, pink, "DS")],
    knownSubjects: ["DS", "OS"],
  };

  it("when the text contradicts the colour, the cell is flagged", () => {
    const scan = assembleGridScan(base)!;
    const d = applyColourMapping(scan, acceptGuesses(scan));
    expect(d.rows[1].cells[0]).toMatchObject({ subject: "DS", flag: "low", reason: "The text reads “OS”, but the colour says DS" });
  });

  it("'different subjects share this colour' keeps each cell's own reading", () => {
    const scan = assembleGridScan(base)!;
    const choices = acceptGuesses(scan);
    choices[scan.groups.find((g) => g.guess === "DS")!.id].perCell = true;
    expect(grid(applyColourMapping(scan, choices)).Tue[0]).toBe("OS");
  });

  it("reads days across the top too (days as columns)", () => {
    const scan = assembleGridScan({
      rows: 3,
      cols: 3,
      header: ["", "Mo", "Tu"],
      labels: ["", "1 9:00-10:00", "2 10:00-11:00"],
      cells: [c(1, 1, pink, "DS"), c(1, 2, blue, "OS"), c(2, 1, blue, "OS"), c(2, 2, pink, "DS")],
      knownSubjects: [],
    })!;
    expect(scan.layout).toBe("days-as-columns");
    expect(grid(applyColourMapping(scan, acceptGuesses(scan)))).toEqual({ Mon: ["DS", "OS"], Tue: ["OS", "DS"] });
  });

  it("infers an unreadable day label from its neighbours", () => {
    const scan = assembleGridScan({ ...base, labels: ["", "M#n", "Tue"] })!;
    expect(scan.days[0]).toMatchObject({ day: "Mon", guessed: true });
  });

  it("gives up (so the word-based scanner can try) when no day labels are readable", () => {
    expect(assembleGridScan({ ...base, labels: ["", "", ""], header: ["", "a", "b", "c"] })).toBeNull();
  });
});
