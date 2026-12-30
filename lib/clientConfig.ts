import type { OfficeId } from "./types";
import type { IecMessageKey, IecPositionType } from "./iecTypes";

/**
 * One recruiting client the interview tracker, pipeline, and texts can run for.
 * IEC is the only configured client today. Add another by appending to CLIENTS
 * and documenting the new id in CLIENTS.md. Do not put real candidate data here.
 */
export type ClientPosition = {
  id: IecPositionType;
  label: string;
  pay: string;
};

export type ClientTextTemplates = Record<IecMessageKey, string>;

export type ClientConfig = {
  id: string;
  name: string;
  shortName: string;
  /** IEC and future Mesa-only clients stay on mesa so Tempe and Mesa stay separate. */
  office: OfficeId;
  logo: string | null;
  /** 0 = Sunday … 6 = Saturday, matching Date#getUTCDay. */
  interviewDays: number[];
  interviewDayLabels: string;
  positions: ClientPosition[];
  payNotes: string;
  interviewAddress: string;
  interviewAddressShort: string;
  startAddress: string;
  expressOfficeAddress: string;
  expressOfficeAddressNote: string;
  expressOfficeEmail: string;
  askForInterview: string;
  askForStart: string;
  interviewContacts: string[];
  startContacts: string[];
  dress: string;
  defaultStartTime: string;
  defaultArriveBy: string;
  defaultHours: string;
  publicPath: string;
  publicUrl: string;
  textTemplates: ClientTextTemplates;
  pipelineDefaultText: string;
};

const IEC_TEMPLATES: ClientTextTemplates = {
  expressConfirmation:
    "Hi {first}, Express here! Your interview with us is {expressDay} {expressDate} at {expressTime}, 849 N Dobson Rd #107 Mesa. Bring 2 forms of ID. Reply YES to confirm",
  iecConfirmation:
    "Hi {first}, IEC group interview {iecDay} {iecDate} at {iecTime}. Ask for Nicole. Info: {link} Reply YES to confirm",
  reminder:
    "Hi {first}, reminder: IEC group interview tomorrow {iecTime}, 1352 W Southern Ave Ste 1 (black door). Arrive 15 min early. Reply YES to confirm",
  reminderMorning:
    "Hi {first}, reminder: IEC group interview today {iecTime}, 1352 W Southern Ave Ste 1 (black door). Arrive 15 min early. Reply YES to confirm",
  hireConfirmation:
    "Congrats {first}! IEC selected you. Start {startDate}, arrive 7:45, ask for Brittney. Info: {link} Reply YES",
  startReminder:
    "Hi {first}, see you tomorrow! IEC start 8 AM, arrive by 7:45, ask for Brittney. 1352 W Southern Ave Ste 1. Reply YES to confirm",
  startDayReminder:
    "Good morning {first}! Today's your first day at IEC. Arrive by 7:45, ask for Brittney. Reply YES when you're on your way",
  notSelected:
    "Hi {first}, thanks for interviewing with IEC. They went with other candidates this time, but we have more openings. Reply if you'd like to hear about them",
  interviewNoShow:
    "Hi {first}, we missed you at the IEC interview today. Reply if you'd still like to be considered for a future group",
};

export const IEC_CLIENT: ClientConfig = {
  id: "iec",
  name: "International Education Corporation",
  shortName: "IEC",
  office: "mesa",
  logo: null,
  interviewDays: [2, 4, 5],
  interviewDayLabels: "Tuesday, Thursday, and Friday",
  positions: [
    { id: "gen_csr", label: "Gen CSR", pay: "$18/hr, then $20/hr after 90 days" },
    { id: "admissions", label: "Admissions", pay: "$18/hr, then $20/hr after 90 days" },
    { id: "financial_aid", label: "Financial Aid", pay: "$18/hr, then $20/hr after 90 days" },
    { id: "collections", label: "Collections", pay: "$25/hr plus commission" },
    { id: "other", label: "Other", pay: "" },
  ],
  payNotes:
    "Admissions, Financial Aid, and Gen CSR: $18/hr, then $20/hr after 90 days. Collections: $25/hr plus commission.",
  interviewAddress:
    "1352 W Southern Ave, Suite #1 Mesa, Arizona 85202 (last suite on the right side of the complex, look for the black door)",
  interviewAddressShort: "1352 W Southern Ave Ste 1",
  startAddress: "1352 W Southern Ave, Mesa, Arizona 85202",
  expressOfficeAddress: "849 N. Dobson Rd. #107 Mesa AZ 85201",
  expressOfficeAddressNote: "(Located inside the Mesa Riverview Complex)",
  expressOfficeEmail: "Jobs.MesaAz@expresspros.com",
  askForInterview: "Nicole",
  askForStart: "Brittney",
  interviewContacts: ["Nicole", "Brandi", "Alex"],
  startContacts: ["Brittney", "Nicole"],
  dress: "BUSINESS CASUAL",
  defaultStartTime: "08:00",
  defaultArriveBy: "7:45AM",
  defaultHours: "M-F, 8-hour shifts between 8 AM and 8 PM",
  publicPath: "/iec/go",
  publicUrl: "https://express-orders-board.vercel.app/iec/go",
  textTemplates: IEC_TEMPLATES,
  pipelineDefaultText:
    "Hi {first}, Express Mesa here. IEC is hiring for admissions and call center roles. Reply YES if you want an interview time.",
};

/** Configured recruiting clients. IEC is first and is the default. */
export const CLIENTS: ClientConfig[] = [IEC_CLIENT];

export const DEFAULT_CLIENT_ID = IEC_CLIENT.id;

export function getClient(id = DEFAULT_CLIENT_ID): ClientConfig {
  const match = CLIENTS.find((client) => client.id === id);
  if (!match) {
    throw new Error(`Unknown recruiting client: ${id}`);
  }
  return match;
}

export function clientInterviewDayError(client: ClientConfig = getClient()): string {
  return `${client.shortName} only interviews on ${client.interviewDayLabels}.`;
}

export function isClientInterviewDay(isoDate: string, client: ClientConfig = getClient()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const [year, month, day] = isoDate.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return client.interviewDays.includes(weekday);
}

export function clientPositionPay(client: ClientConfig, positionType: IecPositionType): string {
  return client.positions.find((item) => item.id === positionType)?.pay ?? "";
}

export function clientPositionLabel(client: ClientConfig, type: IecPositionType, custom = ""): string {
  if (type === "other") return custom.trim() || "Other";
  return client.positions.find((item) => item.id === type)?.label ?? custom;
}
