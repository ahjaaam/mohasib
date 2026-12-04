import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

export default function SidebarToggle({
  collapsed,
  controls,
  onToggle,
}: {
  collapsed: boolean;
  controls: string;
  onToggle: () => void;
}) {
  const label = collapsed ? "Développer la navigation" : "Réduire la navigation";
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <button
      type="button"
      className="sidebar-toggle fixed bottom-5 left-5 z-30 hidden h-9 w-9 items-center justify-center transition-colors duration-200 motion-reduce:transition-none md:flex"
      onClick={onToggle}
      aria-controls={controls}
      aria-expanded={!collapsed}
      aria-label={label}
      title={label}
    >
      <Icon size={18} strokeWidth={2.2} aria-hidden="true" />
    </button>
  );
}
