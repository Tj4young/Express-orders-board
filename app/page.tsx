"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { readStoredOffice } from "@/lib/officeMemory";

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/${readStoredOffice()}`);
  }, [router]);
  return (
    <main className="wrap board-main">
      <p className="eyebrow">Express Employment Professionals</p>
      <h1>Opening the office board…</h1>
    </main>
  );
}
