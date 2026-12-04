"use client";

import { Theme } from "@astryxdesign/core/theme";
import type { ReactNode } from "react";
import { useThemeMode } from "@/lib/theme-mode";
import { themes, defaultThemeSlug } from "../astryx-themes";

export default function AstryxThemeProvider({ children }: { children: ReactNode }) {
  const mode = useThemeMode();

  return <Theme theme={themes[defaultThemeSlug]} mode={mode}>{children}</Theme>;
}
