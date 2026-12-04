"use client";

import type { ReactNode } from "react";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import french from "@astryxdesign/core/locales/fr-FR.generated.js";

export default function ProjectsLayout({ children }: { children: ReactNode }) {
  return (
    <InternationalizationProvider locale="fr-MA" messages={{ fr: french }}>
      {children}
    </InternationalizationProvider>
  );
}
