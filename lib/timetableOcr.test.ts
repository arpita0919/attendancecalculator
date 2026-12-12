import { describe, expect, it } from "vitest";
import {
  cleanSubject,
  draftToSlots,
  findTimeRanges,
  parseDay,
  parseTimetableOcr,
  validateDraft,
  wordsFromTesseract,
  wordsFromText,
  parsePeriodNumber,
  type GridProbe,
  type OcrWord,
  type TimetableDraft,
} from "./timetableOcr";
import tiltedGrid from "./__fixtures__/tesseract-tilted-grid.json";
import colourGridLayout from "./__fixtures__/colour-grid.layout.json";
import colourGridWords from "./__fixtures__/colour-grid.words.json";
import colourGridPsm3Words from "./__fixtures__/colour-grid.psm3.words.json";

/** Subject grid as plain strings: rows[day][period]. */
function grid(d: TimetableDraft) {
  return Object.fromEntries(d.rows.map((r) => [r.day, r.cells.map((c) => c.subject)]));
}
const times = (d: TimetableDraft) => d.periods.map((p) => `${p.startTime}-${p.endTime}`);
const cellAt = (d: TimetableDraft, day: string, i: number) => d.rows.find((r) => r.day === day)!.cells[i];

/* ───────────── building blocks ───────────── */

describe("findTimeRanges", () => {
  it.each([
    ["9:00-10:00", "09:00", "10:00"],
    ["9.00 – 10.00", "09:00", "10:00"],
    ["9-10 AM", "09:00", "10:00"],
    ["11-12 PM", "11:00", "12:00"],
    ["12-1 pm", "12:00", "13:00"],
    ["1:30-2:30", "13:30", "14:30"],
    ["2:00pm-4:00pm", "14:00", "16:00"],
    ["0900-1000", "09:00", "10:00"],
    ["9:00 to 9:50", "09:00", "09:50"],
    ["1O:OO-11:0O", "10:00", "11:00"], // O read for 0
    ["l1:15 - 12:15", "11:15", "12:15"], // l read for 1
    ["10:00 11:00", "10:00", "11:00"], // dash lost entirely
    ["8 a.m. - 9 a.m.", "08:00", "09:00"],
  ])("%s → %s–%s", (text, start, end) => {
    expect(findTimeRanges(text)).toMatchObject([{ startTime: start, endTime: end }]);
  });

  it.each(["Room 204-205", "CS-301", "B1-B2", "2023-2024", "Lab 3"])("ignores %s", (text) => {
    expect(findTimeRanges(text)).toEqual([]);
  });

  it("finds several ranges on one line", () => {
    expect(findTimeRanges("9:00-10:00 10:00-11:00  11:15-12:15").map((r) => r.startTime)).toEqual(["09:00", "10:00", "11:15"]);
  });
});

describe("parseDay", () => {
  it.each([
    ["Mon", "Mon"],
    ["MONDAY", "Mon"],
    ["Tues.", "Tue"],
    ["Thur", "Thu"],
    ["Wednesdav", "Wed"],
    ["Frl", "Fri"],
    ["M0N", "Mon"],
    ["VVed", "Wed"],
    ["Thnrsday", "Thu"],
  ])("%s → %s", (text, day) => {
    expect(parseDay(text)?.day).toBe(day);
  });

  it.each(["The", "Lab", "Maths", "DBMS", "Satellite Comm"])("rejects %s", (text) => {
    expect(parseDay(text)).toBeNull();
  });
});

describe("cleanSubject", () => {
  it.each([
    ["DBMS (LH-201)", "DBMS"],
    ["Data Structures Room 12", "Data Structures"],
    ["OS Lab [B1]", "OS Lab"],
    ["Computer Networks - Dr. Sharma", "Computer Networks"],
    ["CS301 Theory of Computation", "Theory of Computation"],
    ["C++ Programming A-204", "C++ Programming"],
    ["‘Maths —", "Maths"],
  ])("%s → %s", (raw, clean) => {
    expect(cleanSubject(raw)).toBe(clean);
  });
});

/* ───────────── whole photos ───────────── */

describe("parseTimetableOcr — days as rows (typical college grid photo)", () => {
  // Pipes from table borders, mixed time formats, a lunch column, room numbers,
  // a misspelt subject, a lab merged across two periods, a garbled Thursday label
  // and a second text line under some cells.
  const ocr = `
   DEPARTMENT OF COMPUTER ENGINEERING - SEM V  TIME TABLE
 | Day      | 9:00-10:00 | 10.00-11.00     | 11:15 - 12:15  | 12:15-1:15 | 1:15-2:15       | 2:15-3:15  |
 | MON      | DBMS       | Operatlng Systens | CN           | LUNCH      | TOC             | DBMS       |
 |          | (LH-201)   |                 |                |            |                 |            |
 | TUE      | CN         | TOC             | DBMS           | BREAK      | OS Lab                       |
 | WED      | TOC        | DBMS            | Operating Sys  | LUNCH      | CN              | Mini Project |
 | Tnrsdy   | OS         | CN              | TOC            | LUNCH      | DBMS            | OS         |
 | FRI      | DBMS       | ~=;:Pb          | CN             | LUNCH      | Sports          |            |
   Class Teacher: Prof. R. K. Sharma                    HOD: Dr. Mehta
`;
  const known = ["Database Management Systems", "Operating Systems", "Computer Networks", "Theory of Computation", "Operating Systems Lab"];
  const d = parseTimetableOcr(wordsFromText(ocr), { knownSubjects: known });

  it("finds the layout, periods and days", () => {
    expect(d.layout).toBe("days-as-rows");
    // lunch column dropped because nobody has a class in it
    expect(times(d)).toEqual(["09:00-10:00", "10:00-11:00", "11:15-12:15", "13:15-14:15", "14:15-15:15"]);
    expect(d.rows.map((r) => r.day)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri"]);
    expect(d.nearlyEmpty).toBe(false);
  });

  it("snaps OCR names to existing subjects (abbreviations and typos)", () => {
    expect(grid(d).Mon).toEqual(["Database Management Systems", "Operating Systems", "Computer Networks", "Theory of Computation", "Database Management Systems"]);
    expect(cellAt(d, "Mon", 0).raw).toContain("DBMS");
  });

  it("spreads a merged lab cell across both periods it covers", () => {
    expect(grid(d).Tue.slice(3)).toEqual(["Operating Systems Lab", "Operating Systems Lab"]);
  });

  it("flags subjects that aren't in the user's list and garbled cells", () => {
    const mini = cellAt(d, "Wed", 4);
    expect(mini.subject).toBe("Mini Project");
    expect(mini.flag).toBe("low");
    expect(cellAt(d, "Fri", 1).flag).toBe("unrecognised");
    expect(cellAt(d, "Fri", 3).subject).toBe(""); // "Sports" is a non-class like lunch
  });

  it("guesses an unreadable day label from row order and marks it", () => {
    const thu = d.rows.find((r) => r.day === "Thu")!;
    expect(thu.dayGuessed).toBe(true);
    expect(d.flagged).toBeGreaterThanOrEqual(3);
  });

  it("ignores the footer line instead of treating it as classes", () => {
    expect(d.rows.flatMap((r) => r.cells.map((c) => c.raw)).join(" ")).not.toMatch(/Sharma|Mehta/);
  });

  it("saves as TimetableSlots with the lab as one weighted slot", () => {
    const slots = draftToSlots(d);
    expect(slots.filter((s) => s.day === "Mon")).toHaveLength(5);
    expect(slots).toContainEqual({ day: "Tue", subject: "Operating Systems Lab", startTime: "13:15", endTime: "15:15", lectureWeight: 2 });
    expect(slots.every((s) => s.endTime > s.startTime)).toBe(true);
  });
});

describe("parseTimetableOcr — days as columns, am/pm shorthand", () => {
  const ocr = `
Time          Monday       Tuesday        Wednesday     Thursday      Friday
9-10 AM       Maths        Physics        Chemistry     Maths         English
10-11 AM      Physics      Mathematics    English       Chem Lab      Physics
11-12 PM      Chemistry    English        Maths         Chem Lab      Maths
12-1 PM       LUNCH        LUNCH          LUNCH         LUNCH         LUNCH
1-2 PM        English      Chemistry      Physics       Physlcs       Chemistry
`;
  const d = parseTimetableOcr(wordsFromText(ocr));

  it("reads days from the header and periods from the first column", () => {
    expect(d.layout).toBe("days-as-columns");
    expect(times(d)).toEqual(["09:00-10:00", "10:00-11:00", "11:00-12:00", "13:00-14:00"]);
    expect(grid(d).Mon).toEqual(["Maths", "Physics", "Chemistry", "English"]);
    expect(grid(d).Thu).toEqual(["Maths", "Chem Lab", "Chem Lab", "Physics"]);
  });

  it("unifies near-duplicate spellings when the user has no subjects yet, and flags them", () => {
    const thuLast = cellAt(d, "Thu", 3);
    expect(thuLast.subject).toBe("Physics");
    expect(thuLast.raw).toBe("Physlcs");
    expect(thuLast.flag).toBe("low");
  });

  it("merges the back-to-back lab into one 2-lecture slot", () => {
    expect(draftToSlots(d)).toContainEqual({ day: "Thu", subject: "Chem Lab", startTime: "10:00", endTime: "12:00", lectureWeight: 2 });
  });
});

describe("parseTimetableOcr — list layout from an app screenshot", () => {
  const ocr = `
©) 9:41                       ‘al = @
My Timetable
MONDAY
09:00 - 10:00   Mathematics
10:00 - 11:00   Physics (R-12)
11:30 - 12:30   Chemistry
TUESDAY:
09:00 - 10:00   Physics
10:00 - 11:00   English
Wed 9:00-10:00 Mathematics 10:00-11:00 Chemistry
`;
  const d = parseTimetableOcr(wordsFromText(ocr), { knownSubjects: ["Mathematics", "Physics", "Chemistry", "English"] });

  it("tracks the current day and pairs times with subjects", () => {
    expect(d.layout).toBe("list");
    expect(times(d)).toEqual(["09:00-10:00", "10:00-11:00", "11:30-12:30"]);
    expect(grid(d)).toEqual({
      Mon: ["Mathematics", "Physics", "Chemistry"],
      Tue: ["Physics", "English", ""],
      Wed: ["Mathematics", "Chemistry", ""],
    });
    expect(d.flagged).toBe(0);
  });
});

describe("parseTimetableOcr — header with start times only and low-confidence words", () => {
  const ocr = `
          9:00      10:00       11:00      12:00
Mon       DSA       Maths       DBMS       OOP
Tue       OOP       DSA         Mathz      DBMS
`;
  const words: OcrWord[] = wordsFromText(ocr).map((w) => (w.text === "Mathz" ? { ...w, confidence: 41 } : w));
  const d = parseTimetableOcr(words);

  it("builds periods from consecutive start times", () => {
    expect(times(d)).toEqual(["09:00-10:00", "10:00-11:00", "11:00-12:00", "12:00-13:00"]);
  });

  it("highlights words Tesseract wasn't sure about", () => {
    const c = cellAt(d, "Tue", 2);
    expect(c.flag).toBe("low");
    expect(c.subject).toBe("Maths"); // unified with the clean spelling elsewhere
  });
});

describe("parseTimetableOcr — grid whose time header was unreadable", () => {
  const ocr = `
Monday     DSA      Maths     DBMS
Tuesday    OOP      DSA       Maths
`;
  const d = parseTimetableOcr(wordsFromText(ocr));

  it("still builds the grid but leaves times blank and blocks saving until filled", () => {
    expect(d.layout).toBe("days-as-rows");
    expect(grid(d).Tue).toEqual(["OOP", "DSA", "Maths"]);
    expect(d.periods.every((p) => p.startTime === "")).toBe(true);
    expect(validateDraft(d).blocking).toBe(true);
    expect(draftToSlots(d)).toEqual([]);
  });
});

describe("parseTimetableOcr — almost nothing readable", () => {
  it.each([
    ["blurry photo", "~ ., =— | |\n' ; ¦  _\n  ` ."],
    ["empty", ""],
    ["one stray word", "Timetable"],
  ])("%s → nearlyEmpty", (_, ocr) => {
    const d = parseTimetableOcr(wordsFromText(ocr));
    expect(d.nearlyEmpty).toBe(true);
    expect(d.filled).toBe(0);
  });
});

describe("pixel geometry (what Tesseract really returns)", () => {
  it("groups slightly sloped words into rows and splits cells by gap", () => {
    // A photo taken at a slight angle: each row drifts ~2px per column.
    const w = (text: string, x: number, y: number, conf = 90): OcrWord => ({ text, confidence: conf, bbox: { x0: x, x1: x + text.length * 11, y0: y, y1: y + 22 } });
    const page = {
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                { words: [w("9:00-10:00", 200, 40), w("10:00-11:00", 400, 43), w("11:00-12:00", 600, 46)] },
                { words: [w("Mon", 40, 100), w("Data", 200, 103), w("Structures", 252, 103), w("Maths", 400, 106), w("DBMS", 600, 109)] },
                { words: [w("Tue", 40, 160), w("Maths", 200, 163), w("DBMS", 400, 166), w("Data", 600, 169), w("Structures", 652, 169)] },
              ],
            },
          ],
        },
      ],
    };
    const d = parseTimetableOcr(wordsFromTesseract(page));
    expect(grid(d)).toEqual({ Mon: ["Data Structures", "Maths", "DBMS"], Tue: ["Maths", "DBMS", "Data Structures"] });
  });
});

describe("validateDraft", () => {
  it("only checks periods that have a class", () => {
    const v = validateDraft({
      periods: [
        { startTime: "09:00", endTime: "10:00" },
        { startTime: "", endTime: "" },
        { startTime: "11:00", endTime: "10:30" },
      ],
      rows: [{ day: "Mon", dayGuessed: false, cells: ["A", "", "B"].map((s) => ({ subject: s, raw: s, flag: "ok" as const, reason: null })) }],
    });
    expect(v.periodErrors).toEqual([null, null, "Ends before it starts"]);
    expect(v.blocking).toBe(true);
  });

  it("warns (without blocking) about times that look misread", () => {
    const cell = (s: string) => ({ subject: s, raw: s, flag: "ok" as const, reason: null });
    const v = validateDraft({
      periods: [
        { startTime: "09:00", endTime: "10:00" },
        { startTime: "10:00", endTime: "11:00" },
        { startTime: "13:45", endTime: "14:15" }, // "1:15" read as "1:45"
        { startTime: "14:10", endTime: "15:10" }, // overlaps
      ],
      rows: [{ day: "Mon", dayGuessed: false, cells: ["A", "B", "C", "D"].map(cell) }],
    });
    expect(v.periodWarnings).toEqual([null, null, "30 min — check the times", "Overlaps the previous period"]);
    expect(v.blocking).toBe(false);
  });
});

describe("case variants without a subject list", () => {
  it("gives each subject one spelling and capitalises lower-cased codes", () => {
    const d = parseTimetableOcr(wordsFromText(`
          9:00-10:00   10:00-11:00   11:00-12:00
Mon       os           Os            Art
Tue       OS           cn            Art
`));
    expect(grid(d)).toEqual({ Mon: ["OS", "OS", "Art"], Tue: ["OS", "CN", "Art"] });
  });
});

describe("real Tesseract output (tilted phone photo of a ruled grid)", () => {
  // Words exactly as tesseract.js returned them for a photo rotated ~1.6°, after
  // the app's threshold + rule-removal preprocessing. "OS" came back as "0s" and
  // once as "(013)"; the header has a lunch column; a footer sits under the table.
  const words: OcrWord[] = tiltedGrid;
  const known = ["Database Management Systems", "Operating Systems", "Computer Networks", "Theory of Computation", "Operating Systems Lab"];
  const d = parseTimetableOcr(words, { knownSubjects: known });

  it("recovers the grid despite the tilt", () => {
    expect(d.layout).toBe("days-as-rows");
    expect(times(d)).toEqual(["09:00-10:00", "10:00-11:00", "11:15-12:15", "13:15-14:15", "14:15-15:15"]);
    expect(grid(d).Mon).toEqual(["Database Management Systems", "Operating Systems", "Computer Networks", "Theory of Computation", "Database Management Systems"]);
    expect(grid(d).Wed[2]).toBe("Operating Systems"); // "0s"
    expect(grid(d).Tue.slice(3)).toEqual(["Operating Systems Lab", "Operating Systems Lab"]);
  });

  it("highlights the one cell OCR mangled instead of guessing", () => {
    expect(cellAt(d, "Fri", 1)).toMatchObject({ flag: "unrecognised", raw: "(013)" });
    expect(cellAt(d, "Wed", 4)).toMatchObject({ subject: "Mini Project", flag: "low" });
  });
});

/* ───────────── colour-coded grid: period numbers, tiny times, merged labs, split cells ───────────── */

/**
 * A GridProbe answering from the known layout of the rendered timetable the
 * fixture words came from — what lib/ocrImage's pixel probe reports for it.
 */
function layoutProbe(L: typeof colourGridLayout): GridProbe {
  const { colx, rowy, headerTop } = L;
  const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  const cellAt = (x: number, y: number) => {
    const r = rowy.findIndex((y0, i) => i < rowy.length - 1 && y >= y0 && y < rowy[i + 1]);
    const k = colx.findIndex((x0, i) => i < colx.length - 1 && x >= x0 && x < colx[i + 1]);
    return { r, k, cell: L.cells.find((c) => c.row === r && c.c0 <= k && k < c.c1) };
  };
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return {
    verticalRule(xFrom, xTo, y0, y1) {
      let best = { x: (xFrom + xTo) / 2, coverage: 0 };
      colx.forEach((x, k) => {
        if (x < xFrom - 2 || x > xTo + 2) return;
        // Drawn through the header and every row, except inside a merged block.
        let covered = overlap(y0, y1, headerTop, rowy[0]);
        for (let r = 0; r < rowy.length - 1; r++) if (!L.cells.some((c) => c.row === r && c.c0 < k && k < c.c1)) covered += overlap(y0, y1, rowy[r], rowy[r + 1]);
        const coverage = covered / Math.max(1, y1 - y0);
        if (coverage > best.coverage) best = { x, coverage };
      });
      return best;
    },
    horizontalRule(yFrom, yTo, x0, x1) {
      const y = [headerTop, ...rowy].find((v) => v >= yFrom && v <= yTo);
      return y === undefined ? { y: (yFrom + yTo) / 2, coverage: 0 } : { y, coverage: overlap(x0, x1, colx[0], colx[colx.length - 1]) / Math.max(1, x1 - x0) };
    },
    background(box) {
      const { r, k, cell } = cellAt((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2);
      if (r < 0 || k < 0) return [255, 255, 255];
      if (cell?.split) return null;
      if (cell?.fill) return hex(cell.fill) as [number, number, number];
      return k === L.lunchCol ? [228, 228, 228] : [255, 255, 255];
    },
    diagonal(box) {
      return !!cellAt((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2).cell?.split;
    },
  };
}

describe("parsePeriodNumber", () => {
  it.each([["1", 1], ["P3", 3], ["Period 4", 4], ["2nd", 2], ["IV", 4], ["Ill", 3]])("%s → %d", (s, n) => expect(parsePeriodNumber(s)).toBe(n));
  it.each(["2024", "A", "Lab", "0"])("rejects %s", (s) => expect(parsePeriodNumber(s)).toBeNull());
});

describe("colour-coded grid (real Tesseract words, sparse-text mode)", () => {
  // Rendered from a typical college timetable: navy header with period numbers 1–8 and
  // tiny times under them, a lunch column, pastel cells "CODE / room · teacher",
  // "(Lab)" blocks merged over 2–3 periods, two diagonally split batch cells, and a
  // legend under the table. Tesseract read "DS" as "Ds", "EM-III" as "EM-Ill" (at
  // 20–49% confidence) and "OS (Lab)" as "0S (Lab)".
  const probe = layoutProbe(colourGridLayout);
  const d = parseTimetableOcr(colourGridWords, { probe });

  it("maps period numbers to the tiny times under them", () => {
    expect(d.layout).toBe("days-as-rows");
    expect(d.periods.map((p) => p.label)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    expect(times(d)).toEqual(["09:00-09:50", "09:50-10:40", "10:50-11:40", "11:40-12:30", "13:20-14:10", "14:10-15:00", "15:10-16:00", "16:00-16:50"]);
    expect(validateDraft(d).periodWarnings.every((w) => w === null)).toBe(true);
  });

  it("places every word by its position — the whole week comes out right", () => {
    expect(grid(d)).toEqual({
      Mon: ["SPC", "DS", "COA", "EM-III", "DS Lab", "DS Lab", "DS Lab", ""],
      Tue: ["DS", "SPC", "OS", "COA", "DBMS", "OS", "SPC Lab", "SPC Lab"],
      Wed: ["EM-III", "COA", "DBMS", "OS", "COA Lab", "COA Lab", "DS", ""], // "Library" isn't a class
      Thu: ["OS", "SPC", "EM-III", "DBMS", "OS Lab", "OS Lab", "OS Lab", "Mentoring"],
      Fri: ["COA", "OS", "SPC", "DS", "EM-III", "DBMS", "", ""],
      Sat: ["DBMS", "EM-III", "Eng Comm", "Eng Comm", "", "", "", ""],
    });
  });

  it("treats (Lab) blocks as one class covering every period they span", () => {
    const labs = draftToSlots(d).filter((s) => s.lectureWeight > 1);
    expect(labs).toEqual([
      { day: "Mon", subject: "DS Lab", startTime: "13:20", endTime: "16:00", lectureWeight: 3 },
      { day: "Tue", subject: "SPC Lab", startTime: "15:10", endTime: "16:50", lectureWeight: 2 },
      { day: "Wed", subject: "COA Lab", startTime: "13:20", endTime: "15:00", lectureWeight: 2 },
      { day: "Thu", subject: "OS Lab", startTime: "13:20", endTime: "16:00", lectureWeight: 3 },
    ]);
  });

  it("flags diagonally split cells with both subjects", () => {
    expect(cellAt(d, "Tue", 2)).toMatchObject({ subject: "OS", alt: "DBMS", flag: "low" });
    expect(cellAt(d, "Thu", 1)).toMatchObject({ subject: "SPC", alt: "DS", flag: "low" });
    expect(cellAt(d, "Tue", 2).reason).toMatch(/Split cell/);
  });

  it("flags words Tesseract was unsure of, and nothing from the title or legend leaks in", () => {
    expect(cellAt(d, "Mon", 3)).toMatchObject({ subject: "EM-III", flag: "low" });
    expect(d.rows.flatMap((r) => r.cells.map((c) => c.raw)).join(" ")).not.toMatch(/Structured|Coordinator|Timetable/);
  });

  it("without the pixel probe still finds 2-period labs, and asks about the 3-period ones", () => {
    const plain = parseTimetableOcr(colourGridWords);
    expect(grid(plain).Wed.slice(4, 6)).toEqual(["COA Lab", "COA Lab"]);
    expect(cellAt(plain, "Mon", 5)).toMatchObject({ subject: "DS Lab", flag: "low", reason: "Lab — check how many periods it covers" });
  });

  it("matches codes to full course names (as an ERP lists them) and proposes lab subjects", () => {
    const known = ["Structured Programming Concepts", "Data Structures", "Computer Organisation & Architecture", "Engineering Mathematics III", "Database Management Systems", "Operating Systems", "English Communication"];
    const m = parseTimetableOcr(colourGridWords, { probe, knownSubjects: known });
    expect(grid(m).Fri.slice(0, 4)).toEqual(["Computer Organisation & Architecture", "Operating Systems", "Structured Programming Concepts", "Data Structures"]);
    expect(grid(m).Sat.slice(1, 3)).toEqual(["Engineering Mathematics III", "English Communication"]);
    expect(cellAt(m, "Mon", 4)).toMatchObject({ subject: "Data Structures Lab", flag: "low", reason: "New lab subject, based on Data Structures" });
  });
});

describe("colour-coded grid, degraded OCR (automatic page segmentation missed a lot)", () => {
  // Same image read in Tesseract's automatic mode: period number 2 and its time, period
  // number 4 and many cell names are missing; some cells only have their room line.
  const d = parseTimetableOcr(colourGridPsm3Words, { probe: layoutProbe(colourGridLayout) });

  it("puts the missing period back and infers its time from its neighbours, with a warning", () => {
    expect(d.periods.map((p) => p.label)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
    expect(d.periods[1]).toMatchObject({ startTime: "09:50", endTime: "10:50" });
    expect(validateDraft(d).periodWarnings[1]).toMatch(/not readable/);
  });

  it("flags cells where only the room was read, and shaded cells with no text at all", () => {
    expect(cellAt(d, "Mon", 3)).toMatchObject({ subject: "", flag: "unrecognised", raw: "LT-3-NV" });
    expect(cellAt(d, "Mon", 1)).toMatchObject({ subject: "", flag: "unrecognised", reason: "This cell is shaded like a class, but no text could be read" });
    expect(cellAt(d, "Mon", 7)).toMatchObject({ subject: "", flag: "ok" }); // a white, free period
  });

  it("flags a split cell when only one half was readable", () => {
    expect(cellAt(d, "Tue", 2)).toMatchObject({ subject: "OS", flag: "low", reason: "This cell is split in two — only one half was readable" });
  });
});

describe("cells with extra lines (what Chrome-rendered OCR threw up)", () => {
  const ocr = `
          9:00-10:00    10:00-11:00    11:00-12:00    12:00-13:00
Mon       DBMS          EM-III         OS             EM-III

          LT KG         LT-S · AK


Tue       EM-I          EM-III         DBMS           OS
`;
  const d = parseTimetableOcr(wordsFromText(ocr));

  it("a room/teacher line under a subject is not a second subject, even with its digit misread", () => {
    expect(cellAt(d, "Mon", 0)).toMatchObject({ subject: "DBMS", flag: "ok" });
    expect(cellAt(d, "Mon", 0).alt).toBeUndefined();
    expect(cellAt(d, "Mon", 1)).toMatchObject({ subject: "EM-III" });
  });

  it("a numeral OCR garbled ('EM-I' among several 'EM-III') becomes the common spelling, flagged", () => {
    expect(cellAt(d, "Tue", 0)).toMatchObject({ subject: "EM-III", flag: "low", reason: "Read “EM-I” — assumed EM-III" });
  });

  it("when the misreads outnumber the real thing, the longest numeral wins (OCR drops strokes, it doesn't add them)", () => {
    const m = parseTimetableOcr(wordsFromText(`
          9:00-10:00    10:00-11:00    11:00-12:00
Mon       EM-I          EM-III         EM-I
Tue       EM-III        EM-I           OS
`));
    expect(grid(m)).toEqual({ Mon: ["EM-III", "EM-III", "EM-III"], Tue: ["EM-III", "EM-III", "OS"] });
    expect(cellAt(m, "Mon", 0)).toMatchObject({ flag: "low", reason: "Read “EM-I” — assumed EM-III" });
  });

  it("with a subject list, a garbled numeral is guessed from the course stem", () => {
    const m = parseTimetableOcr(wordsFromText(ocr), { knownSubjects: ["Engineering Mathematics III", "Database Management Systems", "Operating Systems"] });
    expect(cellAt(m, "Tue", 0)).toMatchObject({ subject: "Engineering Mathematics III", flag: "low" });
  });
});
