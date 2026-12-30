import type { TextingMode } from "./iecTexting";

export function sharedTestPhone(): string {
  return process.env.TEST_PHONE?.trim() || process.env.IEC_TEST_PHONE?.trim() || "";
}

export function sharedTextingMode(): TextingMode {
  const explicit = process.env.TEXTING_MODE?.trim().toLowerCase() ?? "";
  if (explicit === "off" || explicit === "test" || explicit === "live") return explicit;
  if (process.env.IEC_TEXTING_ENABLED?.trim().toLowerCase() !== "true") return "off";
  if (sharedTestPhone()) return "test";
  return "live";
}

export function matchDestination(candidatePhone: string, candidateName: string): { to: string; prefix: string } {
  const mode = sharedTextingMode();
  if (mode !== "test") return { to: candidatePhone, prefix: "" };
  const test = sharedTestPhone();
  if (!test) return { to: candidatePhone, prefix: "" };
  return { to: test, prefix: `[TEST for ${candidateName}] ` };
}
