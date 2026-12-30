import { normalizeUsPhone } from "./iec";

export function firstNameError(value: string): string | null {
  if (!value.trim()) return "Enter a first name.";
  return null;
}

export function phoneError(value: string): string | null {
  try {
    normalizeUsPhone(value);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Enter a 10-digit US mobile number.";
  }
}

export function personSubmitErrors(firstName: string, phone: string): { firstName: string | null; phone: string | null } {
  return { firstName: firstNameError(firstName), phone: phoneError(phone) };
}

export function personSubmitReady(firstName: string, phone: string): boolean {
  const errors = personSubmitErrors(firstName, phone);
  return !errors.firstName && !errors.phone;
}

export function requirePersonIdentity(firstName: unknown, phone: unknown): { firstName: string; phone: string } {
  const name = typeof firstName === "string" ? firstName.trim() : "";
  if (!name) throw new Error("Enter a first name.");
  return { firstName: name, phone: normalizeUsPhone(phone) };
}
