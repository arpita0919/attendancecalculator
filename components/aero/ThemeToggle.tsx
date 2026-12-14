"use client";

import { useEffect, useSyncExternalStore } from "react";
import { applyThemeColor, nextTheme, resolveTheme, THEME_KEY, type Theme } from "@/lib/theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function readTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  applyThemeColor(document, theme);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function savedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

/** Glossy sun/moon orb for the taskbar tray: switches between the day sky and the night sky. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "light" as Theme);
  const dark = theme === "dark";

  // Until the student picks one, keep following the OS if it flips (e.g. automatic dark mode at sunset).
  useEffect(() => {
    const mq = matchMedia(DARK_QUERY);
    const onChange = () => {
      if (savedTheme() === null) applyTheme(resolveTheme(null, mq.matches));
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const toggle = () => {
    const next = nextTheme(theme);
    applyTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage blocked: the switch still works for this visit */
    }
  };

  const label = dark ? "Switch to day mode" : "Switch to night mode";
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label} className={`theme-orb ${className}`}>
      {dark ? (
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1Z" fill="currentColor" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
          <circle cx="12" cy="12" r="4.6" fill="currentColor" />
          <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M12 2.2v2.4M12 19.4v2.4M2.2 12h2.4M19.4 12h2.4M5.1 5.1l1.7 1.7M17.2 17.2l1.7 1.7M5.1 18.9l1.7-1.7M17.2 6.8l1.7-1.7" />
          </g>
        </svg>
      )}
    </button>
  );
}
