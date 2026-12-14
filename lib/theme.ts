/** Day (light) or night (dark) skin. Kept pure so it can be tested without a browser. */
export type Theme = "light" | "dark";

export const THEME_KEY = "aero-theme";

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
 * Runs in <head> before first paint so night mode never flashes the day sky.
 * Mirrors resolveTheme; wrapped in try because localStorage can throw (private mode, blocked storage).
 */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(THEME_KEY)});var d=s==="dark"||(s!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"}catch(e){}})()`;
