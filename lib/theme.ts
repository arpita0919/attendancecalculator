/** Day (light) or night (dark) skin. Kept pure so it can be tested without a browser. */
export type Theme = "light" | "dark";

export const THEME_KEY = "aero-theme";

/** Browser bar colour for each skin: day sky blue, night navy. */
export const THEME_COLORS: Record<Theme, string> = { light: "#3c9cf0", dark: "#0b1638" };

/** A saved choice, or null when the student never picked one (or storage holds junk). */
export function parseTheme(value: unknown): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

/** A saved choice wins; otherwise follow the OS setting. */
export function resolveTheme(saved: unknown, prefersDark: boolean): Theme {
  return parseTheme(saved) ?? (prefersDark ? "dark" : "light");
}

export function nextTheme(current: Theme): Theme {
  return current === "dark" ? "light" : "dark";
}

/**
 * Points every theme-color meta at the chosen skin's colour, so the phone's browser bar follows the
 * toggle instead of the OS. Both media-gated tags get the same colour, so whichever one matches wins.
 */
export function applyThemeColor(doc: Pick<Document, "querySelectorAll">, theme: Theme) {
  doc.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", THEME_COLORS[theme]));
}

/**
 * Runs in <head> before first paint so night mode never flashes the day sky (Next emits the
 * theme-color metas earlier in <head>, so they already exist here).
 * Mirrors resolveTheme + applyThemeColor; wrapped in try because localStorage can throw (private mode, blocked storage).
 */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(THEME_KEY)});var d=s==="dark"||(s!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";var c=d?${JSON.stringify(THEME_COLORS.dark)}:${JSON.stringify(THEME_COLORS.light)};document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute("content",c)})}catch(e){}})()`;
