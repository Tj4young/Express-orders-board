import type { OfficeId } from "./types";

export type IecConfirmationStatus = "pending" | "confirmed" | "declined";

export type IecOutcome = "pending" | "hired" | "not_selected" | "no_show" | "withdrew";

export type IecPositionType = "gen_csr" | "admissions" | "financial_aid" | "collections" | "other";

export type IecMessageKey =
  | "expressConfirmation"
  | "iecConfirmation"
  | "reminder"
  | "reminderMorning"
  | "hireConfirmation"
  | "startReminder"
  | "startDayReminder"
  | "notSelected"
  | "interviewNoShow";

export type IecMessageSendStatus = "not_sent" | "queued" | "sent" | "failed";

export type IecStage =
  | "express_scheduled"
  | "iec_scheduled"
  | "confirmed"
  | "not_confirmed"
  | "hired"
  | "not_selected"
  | "no_show"
  | "withdrew"
  | "start_confirmed";

export type IecMessageStatus = {
  status: IecMessageSendStatus;
  at: string | null;
  whippyMessageId: string | null;
  needsResend: boolean;
  error: string | null;
};

export type IecHireDetails = {
  startDate: string;
  startTime: string;
  arriveBy: string;
  hours: string;
  startContact: string;
  reportToLocation: string;
  reportToContact: string;
  payRate: string;
  shift: string;
  notes: string;
};

export type IecActivity = {
  id: string;
  at: string;
  summary: string;
};

export type IecCandidate = {
  id: string;
  firstName: string;
  lastName: string;
  /** E.164 US mobile, for example +14805550101. */
  phone: string;
  email: string;
  office: OfficeId;
  positionType: IecPositionType;
  position: string;
  payRate: string;
  recruiterId: string;
  expressInterviewDate: string | null;
  expressInterviewTime: string | null;
  expressContact: string;
  iecInterviewDate: string | null;
  iecInterviewTime: string | null;
  iecContact: string;
  dressCode: string;
  notes: string;
  confirmationStatus: IecConfirmationStatus;
  outcome: IecOutcome;
  hireDetails: IecHireDetails | null;
  messages: Record<IecMessageKey, IecMessageStatus>;
  lastReplyText: string;
  lastReplyAt: string | null;
  startConfirmed: boolean;
  hiredAt: string | null;
  lastAutomatedAt: string | null;
  activity: IecActivity[];
  createdAt: string;
  updatedAt: string;
};

export type IecInfo = {
  company: string;
  companyNote: string;
  roles: string;
  interviewAddress: string;
  interviewDays: string;
  typicalTimes: string;
  interviewFlow: string;
  interviewContacts: string;
  dressCode: string;
  dressOk: string;
  dressNotOk: string;
  candidatePrep: string;
  expressPrep: string;
  payNotes: string;
  schedule: string;
  arriveBy: string;
  startContacts: string;
  admissionsNote: string;
  timekeeping: string;
  attendance: string;
  expressMesaAddress: string;
  expressMesaNote: string;
  expressMesaEmail: string;
  startAddress: string;
  updatedAt: string;
};

export type IecCandidateInput = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  office: OfficeId;
  positionType: IecPositionType;
  position: string;
  payRate: string;
  recruiterId: string;
  expressInterviewDate: string | null;
  expressInterviewTime: string | null;
  expressContact: string;
  iecInterviewDate: string | null;
  iecInterviewTime: string | null;
  iecContact: string;
  dressCode: string;
  notes: string;
};

export type IecCandidatePatch = Partial<IecCandidateInput> & {
  confirmationStatus?: IecConfirmationStatus;
  outcome?: IecOutcome;
  hireDetails?: IecHireDetails | null;
};

export type IecMessagePatch = {
  message: IecMessageKey;
  status: IecMessageSendStatus;
  at?: string | null;
};

export type IecPipelineState = {
  schemaVersion: number;
  candidates: IecCandidate[];
  updatedAt: string;
};

export type IecListFilters = {
  stage?: IecStage | "all";
  office?: OfficeId | "all";
  iecDate?: string;
};
