"use client";

import dynamic from "next/dynamic";

const LiquidGlass = dynamic(() => import("simple-liquid-glass").then((module) => module.LiquidGlass), {
  ssr: false,
});

const lensOptions = { brightness: 0, specular: 0 };

export default function SidebarGlass() {
  return (
    <LiquidGlass
      aria-hidden="true"
      className="app-sidebar-glass"
      style={{ position: "absolute", inset: 0, zIndex: -1, pointerEvents: "none" }}
      material="frosted"
      radius={8}
      blur={6}
      saturation={100}
      aberrationIntensity={0}
      displacementScale={18}
      lensOptions={lensOptions}
      glassColor="hsl(from var(--workspace-control-surface) h s l / 0.94)"
      reveal="immediate"
    />
  );
}
