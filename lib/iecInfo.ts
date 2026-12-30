import { BoardError } from "./board";
import type { IecInfo } from "./iecTypes";

export const IEC_PUBLIC_PATH = "/iec/go";
export const IEC_PUBLIC_URL = `https://express-orders-board.vercel.app${IEC_PUBLIC_PATH}`;

export const DEFAULT_IEC_INFO: IecInfo = {
  company: "International Education Corporation",
  companyNote: "IEC is UEI's parent company. This is an online university call center.",
  roles:
    "Admissions: outbound autodialer calls to interested students. Financial Aid: inbound calls; must not currently be in default on a student loan. Collections: prior experience required, $25/hr plus commission. Gen CSR: historic role.",
  interviewAddress:
    "1352 W Southern Ave, Suite #1, Mesa, AZ 85202, near Southern and Alma School. Last suite on the right side of the complex, look for the black door.",
  interviewDays: "Tuesday, Thursday, Friday. In-person group interviews.",
  typicalTimes: "Usually 10 AM or 2 PM",
  interviewFlow:
    "Introductions, round-robin questions, candidate questions, and maybe a one-on-one with a manager. Arrive 15 minutes early. Ask for Nicole. Brittney from Express also attends.",
  interviewContacts: "Nicole",
  dressCode: "Dress professionally, business casual. Nothing to bring.",
  dressOk:
    "Collared shirts, blouses, cardigans or vests, jeans without rips, clean shoes or sandals with backs.",
  dressNotOk:
    "Rips, flip-flops, slides, pant suits, gym clothes, pajamas, shorts, plain T-shirts, V-necks, tank tops, halter tops.",
  candidatePrep: "Nothing to bring. Just come dressed professionally (business casual).",
  expressPrep:
    "Onboarding is at Express Mesa, 849 N. Dobson Rd. #107, inside the Mesa Riverview Complex. Bring I-9 ID: two forms of valid, unexpired ID or a passport.",
  payNotes:
    "Admissions, Financial Aid, and Gen CSR: $18/hr, then $20/hr after 90 days. Collections: $25/hr plus commission.",
  schedule: "M-F, 8-hour shifts between 8 AM and 8 PM. No weekends.",
  arriveBy: "Starts are Mondays at 8 AM. Arrive by 7:45 AM.",
  startContacts: "Brittney from Express",
  admissionsNote: "Financial Aid: must not currently be in default on a student loan. Collections: prior experience required.",
  timekeeping:
    "Enter hours in the Express Jobs app, due Monday at 5 PM. First paycheck is the Friday after the first week. A Wisely paycard can be picked up at the Mesa office.",
  attendance: "90-day probation. Attendance is watched closely. Zero tolerance for no-call/no-shows.",
  expressMesaAddress: "849 N. Dobson Rd. #107, Mesa AZ 85201",
  expressMesaNote: "Inside the Mesa Riverview Complex",
  expressMesaEmail: "Jobs.MesaAz@expresspros.com",
  startAddress: "1352 W Southern Ave, Suite #1, Mesa, AZ 85202",
  updatedAt: "",
};

const FIELDS: (keyof Omit<IecInfo, "updatedAt">)[] = [
  "company",
  "companyNote",
  "roles",
  "interviewAddress",
  "interviewDays",
  "typicalTimes",
  "interviewFlow",
  "interviewContacts",
  "dressCode",
  "dressOk",
  "dressNotOk",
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
    if (raw[key] !== undefined) next[key] = clean(raw[key], current[key], 500);
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export function mapsUrl(address: string): string {
  const street = address.split(",")[0]?.trim() || address;
  const query = /85202/.test(address) ? "1352 W Southern Ave Suite 1 Mesa AZ 85202" : street;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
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
