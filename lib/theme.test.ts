import { describe, expect, it } from "vitest";
import { applyThemeColor, nextTheme, parseTheme, resolveTheme, THEME_COLORS, THEME_INIT_SCRIPT, THEME_KEY } from "./theme";

describe("theme preference", () => {
  it("follows the OS when nothing is saved", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme(null, false)).toBe("light");
  });

  it("lets a saved choice override the OS", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("ignores junk in storage", () => {
    expect(parseTheme("night")).toBeNull();
    expect(parseTheme(undefined)).toBeNull();
    expect(resolveTheme("DARK", false)).toBe("light");
  });

  it("toggles between the two", () => {
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("light");
  });

  it("the pre-paint script agrees with resolveTheme", () => {
    for (const saved of [null, "light", "dark", "junk"]) {
      for (const prefersDark of [true, false]) {
        const classes = new Set<string>();
        const root = { classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) }, style: { colorScheme: "" } };
        const metas = [fakeMeta(THEME_COLORS.light), fakeMeta(THEME_COLORS.dark)];
        const run = new Function("localStorage", "matchMedia", "document", THEME_INIT_SCRIPT);
        run({ getItem: (k: string) => (k === THEME_KEY ? saved : null) }, () => ({ matches: prefersDark }), {
          documentElement: root,
          querySelectorAll: () => metas,
        });
        const want = resolveTheme(saved, prefersDark);
        expect(classes.has("dark")).toBe(want === "dark");
        expect(root.style.colorScheme).toBe(want);
        expect(metas.map((m) => m.content)).toEqual([THEME_COLORS[want], THEME_COLORS[want]]);
      }
    }
  });

  it("points every theme-color meta at the chosen skin", () => {
    const metas = [fakeMeta(THEME_COLORS.light), fakeMeta(THEME_COLORS.dark)];
    const doc = { querySelectorAll: (sel: string) => (sel === 'meta[name="theme-color"]' ? metas : []) };
    applyThemeColor(doc as unknown as Document, "dark");
    expect(metas.map((m) => m.content)).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
    applyThemeColor(doc as unknown as Document, "light");
    expect(metas.map((m) => m.content)).toEqual([THEME_COLORS.light, THEME_COLORS.light]);
  });
});

function fakeMeta(content: string) {
  const meta = { content, setAttribute: (name: string, value: string) => void (name === "content" && (meta.content = value)) };
  return meta;
}
