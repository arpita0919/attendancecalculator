import { describe, expect, it } from "vitest";
import { cleanCellText, hasLabMarker, levenshtein, normCode, snapCode, subjectCodes } from "./subjectSnap";

describe("levenshtein", () => {
  it.each([["SPC", "SPC", 0], ["SPG", "SPC", 1], ["COA", "C0A", 1], ["EMII", "EMIII", 1], ["", "DS", 2]] as const)("%s ↔ %s = %d", (a, b, d) => {
    expect(levenshtein(a, b)).toBe(d);
  });
});

describe("cleanCellText (the A–Z ( ) - alphabet, applied after OCR)", () => {
  it.each([
    ["0S", "OS"],
    ["0S (Lab)", "OS (Lab)"],
    ["EM-lII", "EM-III"],
    ["EM-1I", "EM-II"],
    ["‘SPC", "SPC"],
    ['"Eng Comm', "Eng Comm"],
    ["DS (Lab).", "DS (Lab)"],
    ["(013", ""],
    ["(0 1)", ""],
    ["COA |", "COA"],
  ])("%s → %s", (raw, clean) => expect(cleanCellText(raw)).toBe(clean));
});

describe("subject codes", () => {
  it("derives the codes a timetable prints from full subject names", () => {
    const codes = subjectCodes(["Structured Programming Concepts", "Engineering Mathematics III", "Computer Organisation & Architecture", "OS"]);
    const of = (s: string) => codes.filter((c) => c.subject === s).map((c) => c.code);
    expect(of("Structured Programming Concepts")).toContain("SPC");
    expect(of("Engineering Mathematics III")).toEqual(expect.arrayContaining(["EM-III", "EMIII", "EM"]));
    expect(of("Computer Organisation & Architecture")).toContain("COA");
    expect(of("OS")).toEqual(["OS"]);
  });

  it("normalises codes for comparison and spots lab markers", () => {
    expect(normCode("DS (Lab)")).toBe("DS");
    expect(normCode("em-iii")).toBe("EM-III");
    expect(hasLabMarker("SPC (LAB)")).toBe(true);
    expect(hasLabMarker("Data Structures Lab")).toBe(true);
    expect(hasLabMarker("Labour Law")).toBe(false);
  });
});

describe("snapCode", () => {
  const codes = subjectCodes(["Structured Programming Concepts", "Data Structures", "Operating Systems", "Engineering Mathematics III", "COA"]);

  it("snaps OCR slips to the closest known code", () => {
    expect(snapCode("SPG", codes)?.subject).toBe("Structured Programming Concepts");
    expect(snapCode("C0A", codes)?.subject).toBe("COA");
    expect(snapCode("EM-II", codes)?.subject).toBe("Engineering Mathematics III");
    expect(snapCode("ds", codes)?.subject).toBe("Data Structures");
  });

  it("never snaps a two-letter code across a letter — OS and DS are different subjects", () => {
    const onlyDs = subjectCodes(["Data Structures"]);
    expect(snapCode("OS", onlyDs)).toBeNull();
    expect(snapCode("QS", codes)).toBeNull();
  });

  it("refuses reads that are too far from anything, or tied between two subjects", () => {
    expect(snapCode("MATHS", codes)).toBeNull();
    const twins = subjectCodes(["ABC", "ABD"]);
    expect(snapCode("ABX", twins)).toBeNull();
  });
});
