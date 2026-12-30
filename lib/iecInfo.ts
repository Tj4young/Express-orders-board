import { BoardError } from "./board";
import type { IecInfo } from "./iecTypes";

export const DEFAULT_IEC_INFO: IecInfo = {
  company: "International Education Corporation",
  companyNote: "Online university call center.",
  interviewAddress:
    "1352 W Southern Ave, Suite #1, Mesa, AZ 85202 (last suite on the right side of the complex, look for the black door)",
  interviewDays: "Tuesday, Thursday, Friday (group interviews)",
  typicalTimes: "10 AM, 2 PM",
  interviewContacts: "Nicole (default), Brandi (Collections), Alex",
  dressCode: "Business casual (no ripped jeans)",
  candidatePrep: "Nothing to bring — just come dressed professionally (business casual).",
  expressPrep:
    "Two forms of valid, unexpired ID or passport. Onboarding documents completed beforehand.",
  payNotes:
    "Gen CSR / Admissions / Financial Aid: $18/hr, bumps to $20/hr once hired on. Collections: $25/hr.",
  schedule: "M-F 8am-5pm",
  arriveBy: "7:45 AM first day",
  startContacts: "Brittney (Admissions/Financial Aid), Nicole (Gen CSR)",
  admissionsNote: "Admissions role: must be available 7am-8pm.",
  timekeeping:
    "Express Jobs app (login = email address) > My Jobs > Hours. Submit by Monday 5pm for the prior week.",
  attendance: "Attendance monitored closely first 60 days.",
  expressMesaAddress: "849 N. Dobson Rd. #107, Mesa AZ 85201",
  expressMesaNote: "Inside the Mesa Riverview Complex",
  expressMesaEmail: "Jobs.MesaAz@expresspros.com",
  startAddress: "1352 W Southern Ave, Mesa, Arizona 85202",
  updatedAt: "",
};

const FIELDS: (keyof Omit<IecInfo, "updatedAt">)[] = [
  "company",
  "companyNote",
  "interviewAddress",
  "interviewDays",
  "typicalTimes",
  "interviewContacts",
  "dressCode",
  "candidatePrep",
  "expressPrep",
  "payNotes",
  "schedule",
  "arriveBy",
  "startContacts",
  "admissionsNote",
  "timekeeping",
  "attendance",
  "expressMesaAddress",
  "expressMesaNote",
  "expressMesaEmail",
  "startAddress",
];

function clean(value: unknown, fallback: string, max: number): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return fallback;
  if (trimmed.length > max) throw new BoardError(`IEC info needs to be ${max} characters or fewer.`);
  return trimmed;
}

export function normalizeIecInfo(raw: unknown): IecInfo {
  const value = raw && typeof raw === "object" ? (raw as Partial<IecInfo>) : {};
  const info = { ...DEFAULT_IEC_INFO };
  for (const key of FIELDS) {
    if (typeof value[key] === "string" && value[key]?.trim()) info[key] = value[key]!.trim();
  }
  info.updatedAt = typeof value.updatedAt === "string" ? value.updatedAt : "";
  return info;
}

export function parseIecInfoInput(body: unknown, current: IecInfo): IecInfo {
  if (!body || typeof body !== "object") throw new BoardError("Missing IEC info.");
  const raw = body as Record<string, unknown>;
  const next = { ...current };
  for (const key of FIELDS) {
    if (raw[key] !== undefined) next[key] = clean(raw[key], current[key], key === "interviewAddress" ? 240 : 400);
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export function mapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

export function interviewContactSuggestions(info: IecInfo): string[] {
  return info.interviewContacts
    .split(",")
    .map((part) => part.replace(/\(.*?\)/g, "").trim())
    .filter(Boolean);
}

export function startContactSuggestions(info: IecInfo): string[] {
  return info.startContacts
    .split(",")
    .map((part) => part.replace(/\(.*?\)/g, "").trim())
    .filter(Boolean);
}
