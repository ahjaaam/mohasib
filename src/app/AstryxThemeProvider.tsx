"use client";

import { Theme } from "@astryxdesign/core/theme";
import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";
import { MARKETING_ROUTES, ROUTES } from "@/lib/routes";
import { useThemeMode } from "@/lib/theme-mode";
import { themes, defaultThemeSlug } from "../astryx-themes";

const lightRoutes = new Set<string>([
  ...MARKETING_ROUTES,
  ROUTES.CONNEXION,
  ROUTES.INSCRIPTION,
  ROUTES.MOT_DE_PASSE_OUBLIE,
  ROUTES.REINITIALISER_MOT_DE_PASSE,
  "/auth",
]);

export default function AstryxThemeProvider({ children }: { children: ReactNode }) {
  const segment = useSelectedLayoutSegment();
  const mode = useThemeMode();

  return <Theme theme={themes[defaultThemeSlug]} mode={lightRoutes.has(`/${segment ?? ""}`) ? "light" : mode}>{children}</Theme>;
}
