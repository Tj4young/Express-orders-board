import type { Metadata } from "next";

import { PhoneInterviewsView } from "@/components/PhoneInterviewsView";

export const metadata: Metadata = { title: "Phone interviews · Express Tempe" };

export default function TempeInterviewsPage() {
  return <PhoneInterviewsView office="tempe" />;
}
