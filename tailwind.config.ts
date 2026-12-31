import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Each colour reads a variable with today's value as its fallback: the
        // public site defines none, so it keeps these exact colours; the system
        // (mis) sets them per theme in src/app/mis.css.
        brand: {
          // The boost multiplies a tint's opacity (borders, muted text) in the
          // system's dark and high-contrast themes; 1 everywhere else.
          purple: "rgb(var(--rf-purple, 75 42 130) / calc(<alpha-value> * var(--rf-purple-boost, 1)))",
          "purple-dark": "rgb(var(--rf-purple-dark, 44 23 80) / <alpha-value>)",
          "purple-light": "rgb(var(--rf-purple-light, 120 86 181) / <alpha-value>)",
          "purple-tint": "rgb(var(--rf-purple-tint, 243 238 250) / <alpha-value>)",
          turquoise: "rgb(var(--rf-turquoise, 47 191 186) / <alpha-value>)",
          // ≥5.1:1 on white, cream, turquoise-tint and purple-tint (AA small text)
          "turquoise-dark": "rgb(var(--rf-turquoise-dark, 20 112 109) / <alpha-value>)",
          "turquoise-tint": "rgb(var(--rf-turquoise-tint, 231 248 247) / <alpha-value>)",
          yellow: "rgb(var(--rf-yellow, 240 180 41) / <alpha-value>)",
          "yellow-dark": "rgb(var(--rf-yellow-dark, 200 138 10) / <alpha-value>)",
          orange: "rgb(var(--rf-orange, 232 103 44) / <alpha-value>)",
          cream: "rgb(var(--rf-cream, 251 249 245) / <alpha-value>)",
          ink: "rgb(var(--rf-ink, 33 20 51) / calc(<alpha-value> * var(--rf-ink-boost, 1)))",
        },
        // The system's own roles (src/app/mis.css sets them; the fallbacks are its light theme).
        surface: "rgb(var(--rf-surface, 255 255 255) / <alpha-value>)",
        primary: {
          DEFAULT: "rgb(var(--rf-primary, 75 42 130) / <alpha-value>)",
          strong: "rgb(var(--rf-primary-strong, 52 28 94) / <alpha-value>)",
        },
        side: {
          DEFAULT: "rgb(var(--rf-side, 33 18 62) / <alpha-value>)",
          raised: "rgb(var(--rf-side-raised, 50 31 88) / <alpha-value>)",
          fg: "rgb(var(--rf-side-fg, 238 232 250) / <alpha-value>)",
        },
        danger: {
          DEFAULT: "rgb(var(--rf-danger, 168 28 40) / <alpha-value>)",
          soft: "rgb(var(--rf-danger-soft, 254 241 241) / <alpha-value>)",
          line: "rgb(var(--rf-danger-line, 247 200 202) / <alpha-value>)",
          solid: "rgb(var(--rf-danger-solid, 196 36 48) / <alpha-value>)",
        },
        warn: {
          DEFAULT: "rgb(var(--rf-warn, 128 72 6) / <alpha-value>)",
          soft: "rgb(var(--rf-warn-soft, 255 246 226) / <alpha-value>)",
          line: "rgb(var(--rf-warn-line, 246 214 140) / <alpha-value>)",
          solid: "rgb(var(--rf-warn-solid, 214 138 8) / <alpha-value>)",
        },
        ok: {
          DEFAULT: "rgb(var(--rf-ok, 12 100 66) / <alpha-value>)",
          soft: "rgb(var(--rf-ok-soft, 231 247 239) / <alpha-value>)",
          line: "rgb(var(--rf-ok-line, 166 222 192) / <alpha-value>)",
          solid: "rgb(var(--rf-ok-solid, 14 126 82) / <alpha-value>)",
        },
        quiet: {
          DEFAULT: "rgb(var(--rf-quiet, 86 80 102) / <alpha-value>)",
          soft: "rgb(var(--rf-quiet-soft, 239 238 244) / <alpha-value>)",
          line: "rgb(var(--rf-quiet-line, 214 211 224) / <alpha-value>)",
          solid: "rgb(var(--rf-quiet-solid, 108 102 124) / <alpha-value>)",
        },
      },
      // The two small sizes grow a little inside the system (mis.css); unchanged elsewhere.
      fontSize: {
        xs: ["var(--rf-text-xs, 0.75rem)", { lineHeight: "var(--rf-leading-xs, 1rem)" }],
        sm: ["var(--rf-text-sm, 0.875rem)", { lineHeight: "var(--rf-leading-sm, 1.25rem)" }],
      },
      fontFamily: {
        display: ["var(--font-display)", "serif"],
        sans: ["var(--font-sans)", "sans-serif"],
      },
      backgroundImage: {
        "canvas-weave":
          "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.08) 1px, transparent 0)",
      },
      keyframes: {
        "rope-draw": {
          "0%": { strokeDashoffset: "1000" },
          "100%": { strokeDashoffset: "0" },
        },
        flicker: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.85" },
        },
      },
      animation: {
        "rope-draw": "rope-draw 2s ease-out forwards",
        flicker: "flicker 3s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
