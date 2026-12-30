import type { Metadata } from "next";

import { IecView } from "@/components/IecView";

export const metadata: Metadata = { title: "IEC history · Express Tempe & Mesa" };

export default function IecHistoryPage() {
  return <IecView section="history" />;
}
