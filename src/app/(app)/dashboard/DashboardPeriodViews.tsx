"use client";

import { VStack } from "@astryxdesign/core/VStack";
import type { ReactNode } from "react";
import { useDashboardPeriodIndex } from "./DashboardCardSlider";

export default function DashboardPeriodViews({ views, className }: { views: ReactNode[]; className?: string }) {
  const periodIndex = useDashboardPeriodIndex();
  return <VStack className={className} aria-live="polite">{views[periodIndex]}</VStack>;
}
