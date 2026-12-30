import type { Metadata } from "next";

import { ZipView } from "@/components/ZipView";

export const metadata: Metadata = { title: "ZipRecruiter · Express Tempe" };

export default function TempeZipPage() {
  return <ZipView office="tempe" />;
}
