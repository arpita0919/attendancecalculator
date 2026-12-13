import { describe, expect, it } from "vitest";
import { applyErp, checkCounts, cleanCourse, duplicateTargets, isNA, matchCourses, parseCount, parseErpOcr, parsePercent, type ErpDecision } from "./erpOcr";
import { wordsFromText } from "./ocrLayout";
import { splitCourseCode } from "./attendance";
import type { SubjectRecord } from "./types";
import erpWords from "./__fixtures__/erp-attendance.words.json";

const brief = (r: ReturnType<typeof parseErpOcr>) => r.rows.map((x) => [x.course, x.attended, x.delivered, x.percent]);

describe("number reading", () => {
  it.each([["32", 32], ["3O", 30], ["l2", 12], ["8", 8], ["N/A", null], ["", null], ["S", null]])("count %s → %s", (s, n) => expect(parseCount(s)).toBe(n));
  it.each([["80.00", 80], ["71.05%", 71.05], ["83,33", 83.33], ["8000", 80], ["6O.5", 60.5], ["120.5", null]])("percent %s → %s", (s, n) => expect(parsePercent(s)).toBe(n));
  it.each(["N/A", "NA", "n/a", "N/4", "-", "—"])("%s is N/A", (s) => expect(isNA(s)).toBe(true));
  it("fixes course numbers OCR mangled", () => {
    expect(cleanCourse("Engineering Mathematics-Ill")).toBe("Engineering Mathematics-III");
    expect(cleanCourse("| Data Structures ~")).toBe("Data Structures");
  });
});

describe("checkCounts", () => {
  it("accepts rows whose percentage matches within 1 point", () => {
    expect(checkCounts(32, 40, 80)).toMatchObject({ flag: "ok" });
    expect(checkCounts(2, 3, 66.0)).toMatchObject({ flag: "ok" }); // 66.67, rounded down by the ERP
  });
  it("flags attended > delivered and suggests the digit OCR most likely misread", () => {
    expect(checkCounts(38, 36, 83.33)).toEqual({ flag: "low", reason: "Attended (38) is more than delivered (36)", suggestion: { field: "attended", value: 30 } });
  });
  it("flags a percentage that disagrees with the counts", () => {
    const c = checkCounts(22, 35, 71.43);
    expect(c.flag).toBe("low");
    expect(c.reason).toBe("The ERP shows 71.43% but 22/35 is 62.9%");
    expect(c.suggestion).toEqual({ field: "attended", value: 25 });
  });
  it("suggests delivered when that's the closer fix", () => {
    // 30/86 can't be 83.33%: 30/36 is one digit away, 72/86 would be two.
    expect(checkCounts(30, 86, 83.33).suggestion).toEqual({ field: "delivered", value: 36 });
  });
});

describe("real Tesseract output of an ERP attendance page", () => {
  // Portal screenshot: nav bar, student details, the 8-column table with wrapped course
  // names and header labels, zebra rows, red percentages under 75, an N/A row, a Totals
  // row and a footnote. OCR read "2024-25 ODD" as "2024250pp" and "Mathematics-III" as
  // "Mathematics-I1|" (8% confidence).
  const r = parseErpOcr(erpWords);

  it("pulls course, attended and delivered for every row, joining wrapped names", () => {
    expect(r.headerFound).toBe(true);
    expect(brief(r)).toEqual([
      ["Structured Programming Concepts", 32, 40, 80],
      ["Data Structures", 27, 38, 71.05],
      ["Computer Organisation & Architecture", 30, 36, 83.33],
      ["Engineering Mathematics-II", 22, 35, 62.86],
      ["Database Management Systems", 25, 30, 83.33],
      ["Operating Systems", 18, 28, 64.29],
      ["Data Structures Lab", 10, 12, 83.33],
      ["Operating Systems Lab", 8, 12, 66.67],
      ["English Communication", 14, 16, 87.5],
    ]);
  });

  it("skips the N/A course and the totals row", () => {
    expect(r.skipped).toEqual([
      { course: "Indian Knowledge System", reason: "N/A" },
      { course: "Total", reason: "Totals row" },
    ]);
  });

  it("flags the course name Tesseract was unsure of; the numbers all check out", () => {
    expect(r.rows[3]).toMatchObject({ flag: "low", reason: "Course name hard to read (44% sure)" });
    expect(r.rows.filter((x) => x.flag !== "ok")).toHaveLength(1);
  });
});

describe("messier OCR: misread digits, lost decimal points, N/A variants", () => {
  const ocr = `
 Attendance Summary   Roll No: 23CSE1042
 #   Study Period   Course Name                   Group Name   Teacher Name      Lecture     Lecture      Percentage
                                                                                  Attended    Delivered
 1   2024-25 ODD    Structured Programming        CSE-3A-G1    Dr. Anil Kumar    32          40           80.00
                    Concepts
 2   2024-25 ODD    Data Structures               CSE-3A-G1    Prof. R. Sharma   3O          38           7105
 3   2024-25 ODD    Computer Organisation &       CSE-3A       Dr. P. Mehta      38          36           83.33
                    Architecture
 4   2024-25 ODD    Engineering Mathematics-Ill   CSE-3A       Dr. N. Verma      22          35           71.43
 5   2024-25 ODD    Indian Knowledge System       CSE-3A       Dr. A. Rao        NA          N/A          N/A
                    Total                                                        142         189          75.13
 * Minimum 75% attendance is required.
`;
  const r = parseErpOcr(wordsFromText(ocr));

  it("reads the rows and repairs OCR slips", () => {
    expect(brief(r)).toEqual([
      ["Structured Programming Concepts", 32, 40, 80],
      ["Data Structures", 30, 38, 71.05],
      ["Computer Organisation & Architecture", 38, 36, 83.33],
      ["Engineering Mathematics-III", 22, 35, 71.43],
    ]);
    expect(r.skipped.map((s) => s.reason)).toEqual(["N/A", "Totals row"]);
  });

  it("flags rows whose numbers don't add up, with a suggested fix", () => {
    expect(r.rows[0].flag).toBe("ok");
    expect(r.rows[1]).toMatchObject({ flag: "low", suggestion: { field: "attended", value: 27 } });
    expect(r.rows[2]).toMatchObject({ flag: "low", reason: "Attended (38) is more than delivered (36)", suggestion: { field: "attended", value: 30 } });
    expect(r.rows[3]).toMatchObject({ flag: "low", suggestion: { field: "attended", value: 25 } });
  });

  it("falls back to row shape when the header was cut off, and says so", () => {
    const noHeader = parseErpOcr(wordsFromText(ocr.split("\n").filter((l) => !/Course Name|Attended/.test(l)).join("\n")));
    expect(noHeader.headerFound).toBe(false);
    expect(noHeader.rows.map((x) => x.course)).toEqual(["Structured Programming", "Data Structures", "Computer Organisation &", "Engineering Mathematics-III"]);
    expect(noHeader.rows[0]).toMatchObject({ flag: "low", reason: "Table header not found — check the course name" });
  });

  it("reports an unreadable photo as nearly empty", () => {
    expect(parseErpOcr(wordsFromText("~~ .. ||\n  ;;")).nearlyEmpty).toBe(true);
  });
});

describe("matching ERP courses to existing subjects", () => {
  const subjects: SubjectRecord[] = ["SPC", "DS", "COA", "EM-III", "DBMS", "OS", "DS Lab", "OS Lab", "Eng Comm"].map((name, i) => ({ id: `s${i}`, name, attended: 0, total: 0 }));
  const id = (name: string) => subjects.find((s) => s.name === name)!.id;

  it("matches full course names to timetable codes", () => {
    const m = matchCourses(
      ["Structured Programming Concepts", "Data Structures", "Data Structures Lab", "English Communication", "Computer Organisation & Architecture"].map((course) => ({ course })),
      subjects,
    );
    expect(m.map((x) => [x.subjectId, x.sure])).toEqual([
      [id("SPC"), true],
      [id("DS"), true],
      [id("DS Lab"), true],
      [id("Eng Comm"), true],
      [id("COA"), true],
    ]);
  });

  it("asks before trusting a weak or ambiguous match", () => {
    // OCR read "-III" as "-II": same stem, different number — probably EM-III, but ask.
    expect(matchCourses([{ course: "Engineering Mathematics-II" }], subjects)[0]).toMatchObject({ subjectId: id("EM-III"), sure: false });
    // Two subjects fit equally well.
    const twin = [{ id: "a", name: "CN", attended: 0, total: 0 }, { id: "b", name: "CNS", attended: 0, total: 0 }];
    expect(matchCourses([{ course: "Computer Networks" }], twin)[0].sure).toBe(false);
  });

  it("adds unknown courses as new subjects", () => {
    expect(matchCourses([{ course: "Indian Knowledge System" }], subjects)[0]).toEqual({ subjectId: null, score: 0, sure: true });
  });

  it("updates counts on save without renaming subjects, and appends new ones", () => {
    const decisions: ErpDecision[] = [
      { course: "Structured Programming Concepts", attended: 32, delivered: 40, subjectId: id("SPC") },
      { course: "Indian Knowledge System", attended: 5, delivered: 6, subjectId: null },
    ];
    const out = applyErp(subjects, decisions);
    expect(out.find((s) => s.id === id("SPC"))).toMatchObject({ id: id("SPC"), name: "SPC", attended: 32, total: 40 });
    expect(out.find((s) => s.id === id("DS"))).toEqual(subjects.find((s) => s.id === id("DS")));
    expect(out[out.length - 1]).toMatchObject({ name: "Indian Knowledge System", attended: 5, total: 6 });
    expect(out).toHaveLength(subjects.length + 1);
  });

  it("spots two rows pointed at the same subject", () => {
    const d = (subjectId: string | null): ErpDecision => ({ course: "x", attended: 1, delivered: 1, subjectId });
    expect([...duplicateTargets([d("a"), d("b"), d("a"), d(null), d(null)])]).toEqual(["a"]);
  });
});

describe("rows that aren't real courses", () => {
  const ocr = `
 #   Study Period   Course Name                   Group Name   Teacher Name      Lecture     Lecture      Percentage
                                                                                  Attended    Delivered
 1   2024-25 ODD    Structured Programming        CSE-3A-G1    Dr. Anil Kumar    32          40           80.00
 2   2024-25 ODD    N/A                           CSE-3A       Dr. A. Rao        2           2            100.00
 3   2024-25 ODD    Data Structures               CSE-3A-G1    Prof. R. Sharma   0           0            0.00
`;
  const r = parseErpOcr(wordsFromText(ocr));

  it("skips a course named N/A and one with nothing delivered", () => {
    expect(r.rows.map((x) => x.course)).toEqual(["Structured Programming"]);
    expect(r.skipped).toEqual([
      { course: "N/A", reason: "N/A" },
      { course: "Data Structures", reason: "None delivered" },
    ]);
  });

  it("never matches an N/A course, nor to a subject named N/A", () => {
    const subjects: SubjectRecord[] = [{ id: "na", name: "N/A", attended: 2, total: 2 }];
    expect(matchCourses([{ course: "N/A" }, { course: "n/a" }], subjects).map((m) => m.subjectId)).toEqual([null, null]);
  });

  it("applyErp ignores N/A and zero-delivered decisions", () => {
    const out = applyErp([], [
      { course: "N/A", attended: 2, delivered: 2, subjectId: null },
      { course: "", attended: 1, delivered: 1, subjectId: null },
      { course: "Maths", attended: 0, delivered: 0, subjectId: null },
    ]);
    expect(out).toEqual([]);
  });
});

describe("course codes in ERP names", () => {
  it.each([
    ["26CSE0105-Structured Programming Concepts", "26CSE0105", "Structured Programming Concepts"],
    ["26CSE0105 - Structured Programming Concepts", "26CSE0105", "Structured Programming Concepts"],
    ["CS301 Data Structures", "CS301", "Data Structures"],
    ["CSE-201: Database Management Systems", "CSE-201", "Database Management Systems"],
    ["21mat101 – Engineering Mathematics-III", "21MAT101", "Engineering Mathematics-III"],
  ])("%s → code %s, name %s", (full, code, name) => {
    expect(splitCourseCode(full)).toEqual({ code, name });
  });

  it.each(["EM-III Tutorial", "C++ Programming", "Engineering Mathematics-III", "MATH2 Calculus", "3D Modelling", "Data Structures Lab"])("leaves %s alone", (full) => {
    expect(splitCourseCode(full)).toEqual({ code: null, name: full });
  });

  it("strips the code from parsed rows and keeps it alongside", () => {
    const r = parseErpOcr(
      wordsFromText(`
 #   Course Name                                   Lecture     Lecture      Percentage
                                                   Attended    Delivered
 1   26CSE0105-Structured Programming Concepts     32          40           80.00
 2   26CSE0107-Data Structures                     27          38           71.05
`),
    );
    expect(r.rows.map((x) => [x.course, x.code])).toEqual([
      ["Structured Programming Concepts", "26CSE0105"],
      ["Data Structures", "26CSE0107"],
    ]);
  });

  it("saves the clean name with the code as a label, and adds the code to matched subjects", () => {
    const subjects: SubjectRecord[] = [{ id: "spc", name: "SPC", attended: 0, total: 0 }];
    const out = applyErp(subjects, [
      { course: "Structured Programming Concepts", code: "26CSE0105", attended: 32, delivered: 40, subjectId: "spc" },
      { course: "Data Structures", code: "26CSE0107", attended: 27, delivered: 38, subjectId: null },
    ]);
    expect(out[0]).toMatchObject({ name: "SPC", code: "26CSE0105", attended: 32, total: 40 });
    expect(out[1]).toMatchObject({ name: "Data Structures", code: "26CSE0107" });
  });

  it("matches the clean course name to a timetable code", () => {
    const subjects: SubjectRecord[] = [{ id: "spc", name: "SPC", attended: 0, total: 0 }];
    const [row] = parseErpOcr(wordsFromText(`
 #   Course Name                                   Lecture     Lecture      Percentage
                                                   Attended    Delivered
 1   26CSE0105-Structured Programming Concepts     32          40           80.00
`)).rows;
    expect(matchCourses([row], subjects)[0]).toMatchObject({ subjectId: "spc", sure: true });
  });
});
