import type { Metadata } from "next";

import { IecView } from "@/components/IecView";

export const metadata: Metadata = { title: "IEC interviews · Express Tempe & Mesa" };

export default function IecPage() {
  return <IecView />;
}
