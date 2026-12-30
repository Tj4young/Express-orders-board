import type { Metadata } from "next";

import { PhoneInterviewsView } from "@/components/PhoneInterviewsView";

export const metadata: Metadata = { title: "Phone interviews · Express Mesa" };

export default function MesaInterviewsPage() {
  return <PhoneInterviewsView office="mesa" />;
}
