import type { OfficeId } from "./types";

export const OFFICE_STORAGE_KEY = "express-office";

export function isOfficeId(value: string | null | undefined): value is OfficeId {
  return value === "tempe" || value === "mesa";
}

export function readStoredOffice(): OfficeId {
  try {
    const value = window.localStorage.getItem(OFFICE_STORAGE_KEY);
    return isOfficeId(value) ? value : "tempe";
  } catch {
    return "tempe";
  }
}

export function writeStoredOffice(office: OfficeId) {
  try {
    window.localStorage.setItem(OFFICE_STORAGE_KEY, office);
  } catch {
    // Private mode can block storage; the toggle still works for this visit.
  }
}

export function officeFromPath(pathname: string): OfficeId | null {
  if (pathname === "/tempe" || pathname.startsWith("/tempe/")) return "tempe";
  if (pathname === "/mesa" || pathname.startsWith("/mesa/")) return "mesa";
  if (pathname === "/iec" || pathname.startsWith("/iec/")) return "mesa";
  return null;
}
