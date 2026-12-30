/**
 * How this device shows the system (mis): theme, text size and contrast.
 * Kept in a cookie (a preference, no personal data) so the server renders the
 * right look at once: no flash, and no script before the page.
 * Edge- and browser-safe: no imports.
 */
export const DISPLAY_COOKIE = "rf-display";

export const THEMES = ["light", "dark", "auto"] as const;
export const TEXT_SIZES = ["md", "lg", "xl"] as const;
export const CONTRASTS = ["normal", "more"] as const;

export type DisplayPrefs = {
  theme: (typeof THEMES)[number];
  text: (typeof TEXT_SIZES)[number];
  contrast: (typeof CONTRASTS)[number];
};

export const DEFAULT_DISPLAY: DisplayPrefs = { theme: "light", text: "md", contrast: "normal" };

const pick = <T extends string>(allowed: readonly T[], value: string | undefined, fallback: T): T =>
  (allowed as readonly string[]).includes(value ?? "") ? (value as T) : fallback;

/** The cookie's value is `theme.text.contrast`; anything else falls back to the defaults. */
export function parseDisplayPrefs(raw: string | null | undefined): DisplayPrefs {
  const [theme, text, contrast] = (raw ?? "").split(".");
  return {
    theme: pick(THEMES, theme, DEFAULT_DISPLAY.theme),
    text: pick(TEXT_SIZES, text, DEFAULT_DISPLAY.text),
    contrast: pick(CONTRASTS, contrast, DEFAULT_DISPLAY.contrast),
  };
}

export const serializeDisplayPrefs = (p: DisplayPrefs) => `${p.theme}.${p.text}.${p.contrast}`;

/** The attributes the wrapper carries; src/app/mis.css reads them. */
export const displayAttributes = (p: DisplayPrefs) => ({
  "data-theme": p.theme,
  "data-text": p.text,
  "data-contrast": p.contrast,
});
