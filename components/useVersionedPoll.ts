"use client";

import { useEffect, useRef } from "react";

export const POLL_MS = 30_000;

export type RecordVersionName =
  | "board"
  | "iec"
  | "pipeline"
  | "tempePipeline"
  | "matches"
  | "zipTempe"
  | "zipMesa"
  | "scheduleTempe"
  | "scheduleMesa"
  | "inquiriesTempe"
  | "inquiriesMesa"
  | "iecInfo";

async function readVersions(): Promise<Partial<Record<RecordVersionName, string>>> {
  const response = await fetch("/api/version", { cache: "no-store" });
  if (!response.ok) return {};
  return (await response.json().catch(() => ({}))) as Partial<Record<RecordVersionName, string>>;
}

function snapshot(body: Partial<Record<RecordVersionName, string>>, keys: RecordVersionName[]): string {
  return keys.map((key) => `${key}:${body[key] ?? "0"}`).join("|");
}

export function useVersionedPoll(
  pull: () => Promise<void>,
  keys: RecordVersionName[],
  enabled = true,
) {
  const pullRef = useRef(pull);
  pullRef.current = pull;
  const lastVersion = useRef("");
  const keySig = keys.join("|");

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const keyList = keySig.split("|").filter(Boolean) as RecordVersionName[];

    const run = async (force: boolean) => {
      if (!force && document.hidden) return;
      try {
        const body = await readVersions();
        const next = snapshot(body, keyList);
        if (!force && lastVersion.current && next === lastVersion.current) return;
        lastVersion.current = next;
        if (!cancelled) await pullRef.current();
      } catch {
        if (!cancelled && (force || !lastVersion.current)) await pullRef.current().catch(() => undefined);
      }
    };

    void run(true);
    const timer = window.setInterval(() => void run(false), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void run(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, keySig, pull]);
}
