import { BoardError } from "./board";
import { formatUsPhone, normalizeUsPhone, type Clock } from "./iec";
import { isOfficeId } from "./officeMemory";
import { isValidISODate } from "./time";
import type { OfficeId } from "./types";
import type {
  ZipApplicant,
  ZipApplicantInput,
  ZipApplicantStatus,
  ZipApplicantView,
  ZipOfficeState,
  ZipSubmittedBefore,
} from "./zipTypes";

const STATUSES: ZipApplicantStatus[] = [
  "new",
  "moved_to_inquiries",
  "moved_to_pipeline",
  "moved_to_interview",
  "phone_interview_booked",
  "not_a_fit",
];

const IEC_CALL_CENTER_TITLE = /call[\s-]?center|admissions|customer[\s-]?service|\bcsr\b/i;

export function isIecCallCenterJobTitle(jobTitle: string): boolean {
  return IEC_CALL_CENTER_TITLE.test(jobTitle.trim());
}

export function canSendZipApplicantToIec(office: OfficeId, jobTitle: string): boolean {
  return office === "mesa" && isIecCallCenterJobTitle(jobTitle);
}

export function zipInquiriesHref(office: OfficeId): string {
  return `/${office}/interviews?tab=inquiries`;
}

export function zipRedisKey(office: OfficeId): string {
  return `express-zip-applicants:v1:${office}`;
}

export function zipLockKey(office: OfficeId): string {
  return `express-zip-applicants:lock:${office}`;
}

export function createInitialZipState(office: OfficeId, now = new Date()): ZipOfficeState {
  return { schemaVersion: 1, office, applicants: [], updatedAt: now.toISOString() };
}

export function parseOfficeId(value: unknown): OfficeId {
  if (typeof value !== "string" || !isOfficeId(value)) throw new BoardError("Choose Tempe or Mesa.");
  return value;
}

function text(value: unknown, label: string, max: number, required: boolean): string {
  if (typeof value !== "string") {
    if (!required) return "";
    throw new BoardError(`Enter a ${label.toLowerCase()}.`);
  }
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    if (!required) return "";
    throw new BoardError(`Enter a ${label.toLowerCase()}.`);
  }
  if (trimmed.length > max) throw new BoardError(`${label} needs to be ${max} characters or fewer.`);
  return trimmed;
}

function parseEmail(value: unknown): string {
  const email = text(value, "Email", 120, false).toLowerCase();
  if (!email) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BoardError("Enter a valid email, or leave it blank.");
  return email;
}

export function parseAppliedAt(value: unknown, fallback: Date): string {
  if (value == null || value === "") return fallback.toISOString();
  if (typeof value !== "string") throw new BoardError("Enter a valid applied date.");
  const trimmed = value.trim();
  if (!trimmed) return fallback.toISOString();
  if (isValidISODate(trimmed)) return `${trimmed}T12:00:00.000Z`;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) throw new BoardError("Enter a valid applied date.");
  return parsed.toISOString();
}

export function splitApplicantName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

export function parseZipApplicantInput(body: unknown, now = new Date()): ZipApplicantInput {
  if (!body || typeof body !== "object") throw new BoardError("Missing applicant details.");
  const raw = body as Record<string, unknown>;
  const name = text(raw.name, "Name", 80, true);
  if (!name) throw new BoardError("Enter a name.");
  return {
    name,
    phone: normalizeUsPhone(raw.phone),
    email: parseEmail(raw.email),
    jobId: text(raw.jobId ?? raw.job_id, "Job id", 80, true),
    jobTitle: text(raw.jobTitle ?? raw.job_title ?? raw.posting, "Job title", 120, false),
    location: text(raw.location ?? raw.jobLocation ?? raw.job_location, "Job location", 120, false),
    candidateUrl: parseCandidateUrl(raw.candidateUrl ?? raw.candidate_url ?? raw.profileUrl),
    appliedAt: parseAppliedAt(raw.appliedAt ?? raw.applied_at, now),
  };
}

export function parseCandidateUrl(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new BoardError("Enter a valid ZipRecruiter profile link, or leave it blank.");
  const trimmed = value.trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BoardError("Enter a valid ZipRecruiter profile link, or leave it blank.");
  }
  if (parsed.protocol !== "https:") throw new BoardError("ZipRecruiter profile links must start with https.");
  return parsed.toString();
}

export function zipDedupeKey(phone: string, jobId: string): string {
  return `${phone}|${jobId}`;
}

export function matchesZipSearch(applicant: ZipApplicant, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const digits = needle.replace(/\D/g, "");
  const haystack = `${applicant.name} ${applicant.phone} ${formatUsPhone(applicant.phone)} ${applicant.email}`.toLowerCase();
  if (haystack.includes(needle)) return true;
  if (digits && applicant.phone.replace(/\D/g, "").includes(digits)) return true;
  return false;
}

function appliedDay(applicant: ZipApplicant): string {
  return applicant.appliedAt.slice(0, 10);
}

export function filterZipApplicants(
  applicants: ZipApplicant[],
  filters: { posting?: string; from?: string; to?: string; query?: string } = {},
): ZipApplicant[] {
  const posting = (filters.posting ?? "").trim();
  const from = (filters.from ?? "").trim();
  const to = (filters.to ?? "").trim();
  return applicants
    .filter((applicant) => {
      if (posting && posting !== "all" && applicant.jobId !== posting && applicant.jobTitle !== posting) return false;
      const day = appliedDay(applicant);
      if (from && day < from) return false;
      if (to && day > to) return false;
      return matchesZipSearch(applicant, filters.query ?? "");
    })
    .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt) || b.pulledAt.localeCompare(a.pulledAt));
}

export function zipPostings(applicants: ZipApplicant[]): Array<{ id: string; title: string }> {
  const seen = new Map<string, string>();
  for (const applicant of applicants) {
    if (!seen.has(applicant.jobId)) seen.set(applicant.jobId, applicant.jobTitle || applicant.jobId);
  }
  return [...seen.entries()]
    .map(([id, title]) => ({ id, title }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

function stamp(state: ZipOfficeState, clock: Clock): ZipOfficeState {
  return { ...state, updatedAt: clock.now.toISOString() };
}

export function upsertZipApplicant(
  state: ZipOfficeState,
  input: ZipApplicantInput,
  clock: Clock,
): { state: ZipOfficeState; applicant: ZipApplicant; created: boolean } {
  const existing = state.applicants.find(
    (applicant) => zipDedupeKey(applicant.phone, applicant.jobId) === zipDedupeKey(input.phone, input.jobId),
  );
  const now = clock.now.toISOString();
  if (existing) {
    const next: ZipApplicant = {
      ...existing,
      name: input.name || existing.name,
      email: input.email || existing.email,
      jobTitle: input.jobTitle || existing.jobTitle,
      location: input.location || existing.location,
      candidateUrl: input.candidateUrl || existing.candidateUrl,
      appliedAt: input.appliedAt || existing.appliedAt,
      pulledAt: now,
      updatedAt: now,
    };
    return {
      created: false,
      applicant: next,
      state: stamp(
        { ...state, applicants: state.applicants.map((applicant) => (applicant.id === existing.id ? next : applicant)) },
        clock,
      ),
    };
  }
  const applicant: ZipApplicant = {
    id: clock.id(),
    office: state.office,
    ...input,
    pulledAt: now,
    status: "new",
    pipelinePersonId: null,
    inquiryId: null,
    lastTextedAt: null,
    lastOutboundText: null,
    lastTextedBy: null,
    doNotText: false,
    createdAt: now,
    updatedAt: now,
  };
  return {
    created: true,
    applicant,
    state: stamp({ ...state, applicants: [...state.applicants, applicant] }, clock),
  };
}

export function setZipApplicantStatus(
  state: ZipOfficeState,
  id: string,
  status: ZipApplicantStatus,
  clock: Clock,
  extras: { pipelinePersonId?: string | null; inquiryId?: string | null } = {},
): { state: ZipOfficeState; applicant: ZipApplicant } {
  const current = state.applicants.find((applicant) => applicant.id === id);
  if (!current) throw new BoardError("That applicant is not on this office's ZipRecruiter list.", 404);
  if (current.office !== state.office) throw new BoardError("That applicant belongs to the other office.", 409);
  const next: ZipApplicant = {
    ...current,
    status,
    pipelinePersonId: extras.pipelinePersonId === undefined ? current.pipelinePersonId : extras.pipelinePersonId,
    inquiryId: extras.inquiryId === undefined ? current.inquiryId : extras.inquiryId,
    updatedAt: clock.now.toISOString(),
  };
  return {
    applicant: next,
    state: stamp(
      { ...state, applicants: state.applicants.map((applicant) => (applicant.id === id ? next : applicant)) },
      clock,
    ),
  };
}

export function recordZipText(
  state: ZipOfficeState,
  id: string,
  entry: { body: string; senderName: string },
  clock: Clock,
): { state: ZipOfficeState; applicant: ZipApplicant } {
  const current = state.applicants.find((applicant) => applicant.id === id);
  if (!current) throw new BoardError("That applicant is not on this office's ZipRecruiter list.", 404);
  if (current.office !== state.office) throw new BoardError("That applicant belongs to the other office.", 409);
  const next: ZipApplicant = {
    ...current,
    lastTextedAt: clock.now.toISOString(),
    lastOutboundText: entry.body,
    lastTextedBy: entry.senderName,
    updatedAt: clock.now.toISOString(),
  };
  return {
    applicant: next,
    state: stamp(
      { ...state, applicants: state.applicants.map((applicant) => (applicant.id === id ? next : applicant)) },
      clock,
    ),
  };
}

export function submittedBeforeForPhone(
  phone: string,
  pipelinePhones: Set<string>,
  interviewPhones: Set<string>,
): ZipSubmittedBefore | null {
  const inPipeline = pipelinePhones.has(phone);
  const inInterviews = interviewPhones.has(phone);
  if (!inPipeline && !inInterviews) return null;
  const parts = [
    inPipeline ? "pipeline" : "",
    inInterviews ? "interviews" : "",
  ].filter(Boolean);
  return {
    inPipeline,
    inInterviews,
    message: `Submitted before · already in ${parts.join(" and ")}`,
  };
}

export function displayZipStatus(
  applicant: ZipApplicant,
  interviewPhones: Set<string>,
): ZipApplicantStatus {
  if (applicant.status === "not_a_fit") return "not_a_fit";
  if (interviewPhones.has(applicant.phone)) return "moved_to_interview";
  return applicant.status;
}

export function attachZipViews(
  applicants: ZipApplicant[],
  pipelinePhones: Set<string>,
  interviewPhones: Set<string>,
): ZipApplicantView[] {
  return applicants.map((applicant) => ({
    ...applicant,
    status: displayZipStatus(applicant, interviewPhones),
    submittedBefore: submittedBeforeForPhone(applicant.phone, pipelinePhones, interviewPhones),
  }));
}

export function normalizeZipState(raw: unknown, office: OfficeId): ZipOfficeState {
  if (!raw || typeof raw !== "object") return createInitialZipState(office);
  const value = raw as Partial<ZipOfficeState>;
  const applicants = Array.isArray(value.applicants) ? value.applicants : [];
  return {
    schemaVersion: 1,
    office,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    applicants: applicants.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Partial<ZipApplicant>;
      if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.phone !== "string") return [];
      if (row.office && row.office !== office) return [];
      return [
        {
          id: row.id,
          office,
          name: row.name,
          phone: row.phone,
          email: typeof row.email === "string" ? row.email : "",
          jobId: typeof row.jobId === "string" ? row.jobId : "",
          jobTitle: typeof row.jobTitle === "string" ? row.jobTitle : "",
          location: typeof row.location === "string" ? row.location : "",
          candidateUrl: typeof row.candidateUrl === "string" ? row.candidateUrl : "",
          appliedAt: typeof row.appliedAt === "string" ? row.appliedAt : new Date().toISOString(),
          pulledAt: typeof row.pulledAt === "string" ? row.pulledAt : new Date().toISOString(),
          status: STATUSES.includes(row.status as ZipApplicantStatus) ? (row.status as ZipApplicantStatus) : "new",
          pipelinePersonId: typeof row.pipelinePersonId === "string" ? row.pipelinePersonId : null,
          inquiryId: typeof row.inquiryId === "string" ? row.inquiryId : null,
          lastTextedAt: typeof row.lastTextedAt === "string" ? row.lastTextedAt : null,
          lastOutboundText: typeof row.lastOutboundText === "string" ? row.lastOutboundText : null,
          lastTextedBy: typeof row.lastTextedBy === "string" ? row.lastTextedBy : null,
          doNotText: row.doNotText === true,
          createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
          updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : new Date().toISOString(),
        } satisfies ZipApplicant,
      ];
    }),
  };
}
