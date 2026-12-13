import type { ArtName } from "./assets";
import { lecturesNeeded, safeSkips } from "./attendance";

export type BuddyMood = "safe" | "borderline" | "below" | "none";

/**
 * MSN buddy per subject:
 *  - lime green  → at/above target with at least one class to spare
 *  - aqua blue   → borderline: within one class of the line (at target with no spare skip, or one lecture short)
 *  - glass       → below target by more than one lecture
 *  - none        → no classes held yet (0/0), so there's no percentage to judge
 */
export function buddyMood(attended: number, total: number, target: number): BuddyMood {
  if (total <= 0) return "none";
  const need = lecturesNeeded(attended, total, target);
  const skips = safeSkips(attended, total, target);
  if (need === 0 && skips >= 1) return "safe";
  if (need <= 1) return "borderline";
  return "below";
}

export const BUDDY_ART: Record<BuddyMood, ArtName> = { safe: "msn-green", borderline: "msn-aqua", below: "msn-glass", none: "msn-buddies" };
export const BUDDY_LABEL: Record<BuddyMood, string> = { safe: "Safe", borderline: "Borderline", below: "Below target", none: "No classes yet" };

/** Buffer badge for a subject's safe skips. */
export function bufferBadge(skips: number): { art: ArtName; label: string } | null {
  if (skips >= 5) return { art: "clover", label: `Lucky clover — ${skips} safe skips` };
  if (skips >= 2) return { art: "jellyfish", label: `Floating jellyfish — ${skips} safe skips` };
  return null;
}
