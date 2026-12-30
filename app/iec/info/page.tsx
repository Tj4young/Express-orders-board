import type { Metadata } from "next";

import { IecPublicInfo } from "@/components/IecPublicInfo";

export const metadata: Metadata = {
  title: "IEC interview details",
  robots: { index: false, follow: false },
};

export default function IecInfoPage() {
  return <IecPublicInfo />;
}
