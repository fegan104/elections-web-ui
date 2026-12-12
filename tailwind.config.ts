import type { Config } from "tailwindcss";

// Material 3 style color roles. Each role is a CSS variable holding space-separated
// RGB channels (see src/app/globals.css), so light/dark values swap with
// prefers-color-scheme and Tailwind opacity modifiers like bg-primary/10 still work.
const role = (name: string) => `rgb(var(--color-${name}) / <alpha-value>)`;

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: role("background"),
        foreground: role("foreground"),
        primary: role("primary"),
        "on-primary": role("on-primary"),
        "primary-container": role("primary-container"),
        "on-primary-container": role("on-primary-container"),
        "secondary-container": role("secondary-container"),
        "on-secondary-container": role("on-secondary-container"),
        "tertiary-container": role("tertiary-container"),
        "on-tertiary-container": role("on-tertiary-container"),
        "success-container": role("success-container"),
        "on-success-container": role("on-success-container"),
        error: role("error"),
        "error-container": role("error-container"),
        "on-error-container": role("on-error-container"),
        surface: role("surface"),
        "on-surface": role("on-surface"),
        "on-surface-variant": role("on-surface-variant"),
        "surface-container-low": role("surface-container-low"),
        "surface-container": role("surface-container"),
        "surface-container-high": role("surface-container-high"),
        "surface-container-highest": role("surface-container-highest"),
        outline: role("outline"),
        "outline-variant": role("outline-variant"),
        "inverse-surface": role("inverse-surface"),
        "inverse-on-surface": role("inverse-on-surface"),
        "inverse-primary": role("inverse-primary"),
        "chart-elected": role("chart-elected"),
        "chart-continuing": role("chart-continuing"),
        "chart-exhausted": role("chart-exhausted"),
      },
      // Bare `ring-1` (outlined buttons) uses the primary color, so it adapts to dark mode.
      ringColor: {
        DEFAULT: "rgb(var(--color-primary) / 0.5)",
      },
    },
  },
  plugins: [],
} satisfies Config;
