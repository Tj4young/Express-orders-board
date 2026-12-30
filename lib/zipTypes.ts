import type { OfficeId } from "./types";

export type ZipApplicantStatus =
  | "new"
  | "moved_to_inquiries"
  | "moved_to_pipeline"
  | "moved_to_interview"
  | "phone_interview_booked"
  | "not_a_fit";

export const ZIP_STATUS_LABELS: Record<ZipApplicantStatus, string> = {
  new: "New",
  moved_to_inquiries: "In Inquiries",
  moved_to_pipeline: "Moved to pipeline",
  moved_to_interview: "Moved to interview",
  phone_interview_booked: "Phone interview booked",
  not_a_fit: "Not a fit",
};

export type ZipApplicant = {
  id: string;
  office: OfficeId;
  name: string;
  phone: string;
  email: string;
  jobId: string;
  jobTitle: string;
  location: string;
  candidateUrl: string;
  appliedAt: string;
  pulledAt: string;
  status: ZipApplicantStatus;
  pipelinePersonId: string | null;
  inquiryId: string | null;
  lastTextedAt: string | null;
  lastOutboundText: string | null;
  lastTextedBy: string | null;
  doNotText: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ZipApplicantInput = {
  name: string;
  phone: string;
  email: string;
  jobId: string;
  jobTitle: string;
  location: string;
  candidateUrl: string;
  appliedAt: string;
};

export type ZipOfficeState = {
  schemaVersion: number;
  office: OfficeId;
  applicants: ZipApplicant[];
  updatedAt: string;
};

export type ZipSubmittedBefore = {
  inPipeline: boolean;
  inInterviews: boolean;
  message: string;
};

export type ZipApplicantView = ZipApplicant & {
  submittedBefore: ZipSubmittedBefore | null;
};
