import type { Metadata } from "next";

import { ZipView } from "@/components/ZipView";

export const metadata: Metadata = { title: "ZipRecruiter · Express Mesa" };

export default function MesaZipPage() {
  return <ZipView office="mesa" />;
}
