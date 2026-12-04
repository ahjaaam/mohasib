import { Suspense } from "react";
import InsightsPage from "./InsightsPage";

export const metadata = { title: "Analyse | Mohasib" };

export default function Page() {
  return <Suspense><InsightsPage /></Suspense>;
}
