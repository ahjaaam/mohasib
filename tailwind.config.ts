import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontSize: {
        "dashboard-summary": "0.8125rem",
      },
      backgroundImage: {
        "marketing-hero": "var(--background-marketing-hero)",
      },
      spacing: {
        "dashboard-send": "1.625rem",
        "sidebar-icon": "1.1875rem",
        "sidebar-logo": "2rem",
        "workspace-gutter": "2.125rem",
      },
      colors: {
        "marketing-canvas": "light-dark(var(--color-workspace-canvas), var(--color-background-body))",
        "marketing-ink": "var(--color-button-primary)",
        "marketing-on-ink": "var(--color-button-on-primary)",
        "marketing-muted": "var(--color-marketing-hero-muted)",
        "calendar-surface": "var(--color-calendar-surface)",
        "calendar-green": { DEFAULT: "var(--color-background-green)", text: "var(--color-text-green)", border: "var(--color-border-green)" },
        "calendar-red": { DEFAULT: "var(--color-background-red)", text: "var(--color-text-red)", border: "var(--color-border-red)" },
        "calendar-blue": { DEFAULT: "var(--color-background-blue)", text: "var(--color-text-blue)", border: "var(--color-border-blue)" },
        "calendar-purple": { DEFAULT: "var(--color-background-purple)", text: "var(--color-text-purple)", border: "var(--color-border-purple)" },
        "astryx-border": "var(--color-border)",
        "settings-sidebar": "var(--color-settings-sidebar)",
        "settings-sidebar-active": "var(--color-settings-sidebar-active)",
        "astryx-hover": "var(--color-overlay-hover)",
        "astryx-text": "var(--color-text-primary)",
        "astryx-surface": "var(--color-background-surface)",
        "astryx-secondary": "var(--color-text-secondary)",
        "workspace-accent": "var(--color-workspace-accent)",
        navy: {
          DEFAULT: "#0D1526",
          light: "#1a2744",
          muted: "#2a3a5c",
        },
        gold: {
          DEFAULT: "rgb(var(--color-brand-accent-rgb) / <alpha-value>)",
          light: "var(--gold2)",
          dark: "var(--color-brand-accent-dark)",
        },
        cream: {
          DEFAULT: "#FFFFFF",
          dark: "#F0F0E8",
        },
      },
      fontFamily: {
        sans: ["'Plus Jakarta Sans'", "sans-serif"],
        serif: ["'Ledger'", "Georgia", "serif"],
      },
    },
  },
  plugins: [],
};

export default config;
