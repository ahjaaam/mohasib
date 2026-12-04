"use client";
import { Check, CircleHelp, LoaderCircle, TriangleAlert } from "lucide-react";
import type { ToolProgress as Progress } from "@/lib/chat-progress";
import styles from "./ToolProgress.module.css";
export default function ToolProgress({ progress }: { progress: Progress }) {
  const Icon = progress.state === "running" ? LoaderCircle : progress.state === "failed" ? TriangleAlert : progress.state === "needs_input" ? CircleHelp : Check;
  return <div className={`${styles.progress} ${progress.state === "failed" ? styles.failed : ""}`} role="status" aria-live="polite" aria-atomic="true">
    <Icon size={14} aria-hidden="true" className={progress.state === "running" ? styles.spin : undefined} />
    <div><span>{progress.label}</span>{progress.state === "failed" && progress.detail && <p>{progress.detail}</p>}</div>
  </div>;
}
