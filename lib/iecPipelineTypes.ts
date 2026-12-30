import type { OfficeId } from "./types";

export type PipelineStatus = "active" | "not_interested" | "unreachable" | "do_not_text" | "moved";

export type PipelineReplyClass = "interested" | "not_interested" | "stop" | "other" | "";

export type PipelineTab = "active" | "interested" | "not_interested" | "no_reply";

export type PipelineHistoryItem = {
  id: string;
  at: string;
  summary: string;
};

export type PipelineTextLog = {
  id: string;
  at: string;
  body: string;
  status: "sent" | "queued" | "skipped" | "failed";
  reason: string;
  whippyMessageId: string | null;
};

export type PipelinePerson = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  office: OfficeId;
  positionInterest: string;
  source: string;
  dateSpokenTo: string;
  notes: string;
  doNotAutoText: boolean;
  status: PipelineStatus;
  linkedCandidateId: string | null;
  lastTextedAt: string | null;
  lastReply: string;
  replyClass: PipelineReplyClass;
  history: PipelineHistoryItem[];
  textLog: PipelineTextLog[];
  createdAt: string;
  updatedAt: string;
};

export type PipelinePersonInput = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  office: OfficeId;
  positionInterest: string;
  source: string;
  dateSpokenTo: string;
  notes: string;
};

export type PipelineState = {
  schemaVersion: number;
  people: PipelinePerson[];
  queuedBulk: QueuedBulkText | null;
  updatedAt: string;
};

export type QueuedBulkText = {
  id: string;
  body: string;
  recipientIds: string[];
  createdAt: string;
};

export type StopListState = {
  schemaVersion: number;
  phones: string[];
  updatedAt: string;
};
