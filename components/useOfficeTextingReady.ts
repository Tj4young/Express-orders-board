"use client";

import { useEffect, useState } from "react";

import type { OfficeId } from "@/lib/types";

const PASSCODE_KEY = "express-orders-passcode";

export function useOfficeTextingReady(office: OfficeId, unlocked: boolean) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!unlocked) {
      setReady(false);
      return;
    }
    const passcode = window.localStorage.getItem(PASSCODE_KEY) ?? "";
    void fetch(`/api/texting/status?office=${office}`, {
      headers: passcode ? { "x-team-passcode": passcode } : undefined,
      cache: "no-store",
    })
      .then((response) => response.json())
      .then((body: { ready?: boolean }) => setReady(body.ready === true))
      .catch(() => setReady(false));
  }, [office, unlocked]);

  return ready;
}
