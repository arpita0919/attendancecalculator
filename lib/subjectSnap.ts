/**
 * Snaps a short OCR read of a timetable cell ("SPG", "C0A", "DS (LAB)") to the
 * closest known subject code by edit distance. Pure.
 */

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const STOP = new Set(["OF", "AND", "THE", "TO", "IN", "FOR", "A", "AN", "WITH"]);
const LAB_RE = /\b(LAB|LABS|LABORATORY|PRACTICAL|PRAC)\b/;
const NUMERAL_RE = /^(?:[IVX]{1,4}|\d{1,2})$/;

/** Canonical form for comparing codes: upper case, letters/digits/hyphens, no lab marker. */
export function normCode(s: string): string {
  return s
    .toUpperCase()
    .replace(/[([{]\s*(LAB|LABS|P|PRACTICAL|PRAC)\s*[)\]}]/g, " ")
    .replace(LAB_RE, " ")
    .replace(/&/g, " AND ")
    .replace(/[^A-Z0-9-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Restricts a cell read to the timetable alphabet (letters, "(", ")", "-")
 * after undoing OCR's usual confusions: "0S" → "OS", "EM-lII" → "EM-III",
 * "‘SPC" → "SPC". Tesseract's own whitelist does this worse — it drops spaces
 * and zeroes its confidence — so the filter runs on the result instead.
 */
export function cleanCellText(raw: string): string {
  let t = raw
    .replace(/[‘’'"“”`´«»]/g, "")
    .split(/\s+/)
    .map((tok) => {
      let x = tok.replace(/-([Il1|]+)(?=$|\))/, (_, n: string) => `-${"I".repeat(n.length)}`);
      if (/[A-Za-z]/.test(x)) x = x.replace(/0/g, "O").replace(/5/g, "S").replace(/8/g, "B").replace(/1/g, "I");
      return x;
    })
    .join(" ")
    .replace(/[^A-Za-z()\- ]+/g, "")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")");
  // Drop unmatched brackets and stray leading/trailing hyphens.
  const chars = [...t];
  const open: number[] = [];
  const drop = new Set<number>();
  chars.forEach((ch, i) => {
    if (ch === "(") open.push(i);
    else if (ch === ")") {
      if (open.length) open.pop();
      else drop.add(i);
    }
  });
  open.forEach((i) => drop.add(i));
  t = chars.filter((_, i) => !drop.has(i)).join("").replace(/\(\s*\)/g, "");
  return t.replace(/\s+/g, " ").replace(/^[\s-]+|[\s-]+$/g, "").trim();
}

export const hasLabMarker = (s: string) => /[([{]\s*(LAB|LABS|P|PRACTICAL|PRAC)\s*[)\]}]/i.test(s) || LAB_RE.test(s.toUpperCase());

export interface SubjectCode {
  /** What a timetable cell would show: "SPC", "EM-III", "OS". */
  code: string;
  /** The user's subject it stands for: "Structured Programming Concepts". */
  subject: string;
}

/**
 * Codes a timetable might print for each known subject: the name itself when
 * it's already short, plus its initials ("Engineering Mathematics III" →
 * "EM-III", "EMIII", "EM").
 */
export function subjectCodes(known: string[]): SubjectCode[] {
  const out: SubjectCode[] = [];
  const seen = new Set<string>();
  const add = (code: string, subject: string) => {
    const c = code.replace(/\s+/g, " ").trim();
    const k = `${c}|${subject}`;
    if (c && !seen.has(k)) {
      seen.add(k);
      out.push({ code: c, subject });
    }
  };
  for (const subject of known) {
    const n = normCode(subject);
    if (!n) continue;
    add(n, subject);
    const words = n.split(" ").filter((w) => !STOP.has(w));
    const last = words[words.length - 1];
    const numeral = words.length > 1 && NUMERAL_RE.test(last) ? last : null;
    const core = numeral ? words.slice(0, -1) : words;
    if (core.length >= 2) {
      const initials = core.map((w) => w[0]).join("");
      add(initials, subject);
      if (numeral) {
        add(`${initials}-${numeral}`, subject);
        add(`${initials}${numeral}`, subject);
      }
    }
  }
  return out;
}

export interface Snap {
  code: string;
  subject: string;
  distance: number;
}

/**
 * The known code closest to an OCR read, if it is close enough to trust:
 * one edit for codes up to 4 characters, two for longer ones. Returns null
 * when nothing is close or two different subjects tie.
 */
export function snapCode(read: string, codes: SubjectCode[]): Snap | null {
  const r = normCode(read).replace(/\s+/g, "");
  if (r.length < 2 || !codes.length) return null;
  let best: Snap | null = null;
  let tie = false;
  for (const c of codes) {
    const k = c.code.replace(/\s+/g, "");
    const d = levenshtein(r, k);
    if (!best || d < best.distance) {
      best = { ...c, distance: d };
      tie = false;
    } else if (d === best.distance && c.subject !== best.subject) tie = true;
  }
  if (!best) return null;
  const len = Math.max(r.length, best.code.replace(/\s+/g, "").length);
  // Two-letter codes one edit apart are different subjects ("OS" vs "DS"): exact only.
  const limit = len <= 2 ? 0 : len <= 4 ? 1 : 2;
  if (best.distance > limit || (tie && best.distance > 0)) return null;
  return best;
}
