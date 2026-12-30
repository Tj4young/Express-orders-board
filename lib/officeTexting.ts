import { officeWhippyConfig } from "./officeWhippy";
import { sharedTestPhone } from "./textingMode";
import type { OfficeId } from "./types";
import { TEXTING_NOT_SET_UP } from "./bulkText";

export type OfficeTextingStatus = {
  office: OfficeId;
  ready: boolean;
  mode: "off" | "test" | "live" | "unset";
  reason: string;
};

/** Bulk list texts follow TEXTING_MODE only. IEC_TEXTING_ENABLED is left alone. */
export function officeBulkTextingMode(): "off" | "test" | "live" | "unset" {
  const explicit = process.env.TEXTING_MODE?.trim().toLowerCase() ?? "";
  if (explicit === "off" || explicit === "test" || explicit === "live") return explicit;
  return "unset";
}

export function officeBulkTextingStatus(office: OfficeId): OfficeTextingStatus {
  const mode = officeBulkTextingMode();
  const whippy = officeWhippyConfig(office);
  if (mode === "unset" || mode === "off") {
    return { office, ready: false, mode, reason: TEXTING_NOT_SET_UP };
  }
  if (!whippy.apiKey || !whippy.channelId) {
    return { office, ready: false, mode, reason: TEXTING_NOT_SET_UP };
  }
  if (mode === "test" && !sharedTestPhone()) {
    return { office, ready: false, mode, reason: TEXTING_NOT_SET_UP };
  }
  return { office, ready: true, mode, reason: "" };
}

export function officeBulkDestination(candidatePhone: string, candidateName: string): { to: string; prefix: string } {
  const mode = officeBulkTextingMode();
  if (mode !== "test") return { to: candidatePhone, prefix: "" };
  const test = sharedTestPhone();
  if (!test) return { to: candidatePhone, prefix: "" };
  return { to: test, prefix: `[TEST for ${candidateName}] ` };
}
