import "server-only";

import { readFile } from "fs/promises";
import path from "path";

import { BoardError } from "./board";
import { getClient } from "./clientConfig";
import { formatUsPhone } from "./iec";
import { getPipelineRepository } from "./iecPipelineStore";
import { getIecRepository } from "./iecStore";
import { bumpFileVersion, bumpRedisVersion, readJsonFile, redisCommand, redisEnv, withFileLock, withRedisLock, writeJsonFile } from "./kvStore";
import { RECORD_VERSION_KEYS } from "./versions";
import { splitPersonName } from "./schedule";
import type { PhoneBooking, SubmittedBeforeFlag } from "./scheduleTypes";
import { getScheduleRepository } from "./scheduleStore";
import { getRepository } from "./store";
import type { OfficeId } from "./types";

type PipelineStoreModule = {
  getPipelineRepository: typeof getPipelineRepository;
  getOfficePipelineRepository?: (office: OfficeId) => ReturnType<typeof getPipelineRepository>;
};

type ZipApplicantRow = {
  id: string;
  office?: string;
  name?: string;
  phone?: string;
  status?: string;
  phoneInterviewBookingId?: string | null;
  phoneInterviewSlotStart?: string | null;
  updatedAt?: string;
};

type ZipOfficeBlob = {
  schemaVersion?: number;
  office?: string;
  applicants?: ZipApplicantRow[];
  updatedAt?: string;
};

function zipRedisKey(office: OfficeId): string {
  return `express-zip-applicants:v1:${office}`;
}

function zipLockKey(office: OfficeId): string {
  return `express-zip-applicants:lock:${office}`;
}

function zipFilePath(office: OfficeId): string {
  const override = office === "tempe" ? process.env.ZIP_FILE_TEMPE : process.env.ZIP_FILE_MESA;
  if (override) return override;
  return path.join(process.cwd(), "data", `zip-applicants-${office}.json`);
}

async function readOfficePipelinePeople(office: OfficeId): Promise<Array<{ phone: string; office: string }>> {
  const store = (await import("./iecPipelineStore")) as PipelineStoreModule;
  if (typeof store.getOfficePipelineRepository === "function") {
    const state = await store.getOfficePipelineRepository(office).read();
    return state.people;
  }
  if (office === "mesa") {
    const state = await store.getPipelineRepository().read();
    return state.people;
  }
  return [];
}

export async function submittedBeforeForOffice(
  office: OfficeId,
  phone: string,
): Promise<SubmittedBeforeFlag | null> {
  const pipelinePeople = await readOfficePipelinePeople(office);
  const inPipeline = pipelinePeople.some((person) => person.phone === phone && person.office === office);
  let inInterviews = false;
  if (office === "mesa") {
    const interviews = await getIecRepository().interviewPhones("mesa");
    inInterviews = interviews.has(phone);
  }
  if (!inPipeline && !inInterviews) return null;
  const parts = [inPipeline ? "pipeline" : "", inInterviews ? "interviews" : ""].filter(Boolean);
  return {
    inPipeline,
    inInterviews,
    message: `Submitted before · already in ${parts.join(" and ")}`,
  };
}

async function readZipBlob(office: OfficeId): Promise<ZipOfficeBlob | null> {
  const env = redisEnv();
  if (env) {
    const result = await redisCommand(env, ["GET", zipRedisKey(office)]);
    if (typeof result !== "string" || !result) return null;
    try {
      return JSON.parse(result) as ZipOfficeBlob;
    } catch {
      return null;
    }
  }
  if (process.env.VERCEL) return null;
  try {
    const raw = await readFile(zipFilePath(office), "utf8");
    return JSON.parse(raw) as ZipOfficeBlob;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    return null;
  }
}

async function writeZipBlob(office: OfficeId, blob: ZipOfficeBlob): Promise<void> {
  const env = redisEnv();
  const next = { ...blob, office, updatedAt: new Date().toISOString() };
  if (env) {
    await redisCommand(env, ["SET", zipRedisKey(office), JSON.stringify(next)]);
    await bumpRedisVersion(env, office === "tempe" ? RECORD_VERSION_KEYS.zipTempe : RECORD_VERSION_KEYS.zipMesa);
    return;
  }
  if (process.env.VERCEL) return;
  await writeJsonFile(zipFilePath(office), next);
  await bumpFileVersion(zipFilePath(office));
}

/**
 * If PR #20's ZipRecruiter store is present, mark matching applicants
 * "Phone interview booked". Missing store or files are ignored.
 */
export async function linkZipApplicantBooking(booking: PhoneBooking): Promise<void> {
  const office = booking.office;
  try {
    const { getZipRepository } = await import("./zipStore");
    const zip = getZipRepository(office);
    const state = await zip.read();
    for (const applicant of state.applicants) {
      const phoneMatch = applicant.phone === booking.phone;
      const refMatch = Boolean(booking.sourceRef) && applicant.id === booking.sourceRef;
      if (!phoneMatch && !refMatch) continue;
      await zip.setStatus(applicant.id, "phone_interview_booked");
    }
    return;
  } catch {
    // Fall through to the raw store path if the Zip repository is unavailable.
  }
  const apply = async () => {
    const blob = await readZipBlob(office);
    if (!blob || !Array.isArray(blob.applicants) || blob.applicants.length === 0) return;
    let changed = false;
    const applicants = blob.applicants.map((applicant) => {
      if (applicant.office && applicant.office !== office) return applicant;
      const phoneMatch = applicant.phone === booking.phone;
      const refMatch = Boolean(booking.sourceRef) && applicant.id === booking.sourceRef;
      if (!phoneMatch && !refMatch) return applicant;
      changed = true;
      return {
        ...applicant,
        status: "phone_interview_booked",
        phoneInterviewBookingId: booking.id,
        phoneInterviewSlotStart: booking.slotStart,
        updatedAt: new Date().toISOString(),
      };
    });
    if (!changed) return;
    await writeZipBlob(office, { ...blob, applicants });
  };

  const env = redisEnv();
  try {
    if (env) {
      await withRedisLock(env, zipLockKey(office), "ZipRecruiter is busy. Try again.", apply);
      return;
    }
    if (process.env.VERCEL) return;
    const filePath = zipFilePath(office);
    try {
      await readFile(filePath, "utf8");
    } catch {
      return;
    }
    await withFileLock(filePath, "ZipRecruiter is busy. Try again.", apply);
  } catch {
    // Zip store is optional until PR #20 lands.
  }
}

function mesaRecruiterId(recruiters: Array<{ id: string; office: string }>): string {
  const mesa = recruiters.find((person) => person.office === "mesa");
  if (!mesa) throw new BoardError("Add a Mesa recruiter before moving someone to an IEC interview.");
  return mesa.id;
}

export async function moveBookingToInPerson(office: OfficeId, bookingId: string): Promise<PhoneBooking> {
  const repo = getScheduleRepository(office);
  const state = await repo.read();
  const booking = state.bookings.find((item) => item.id === bookingId);
  if (!booking) throw new BoardError("That phone interview is not on this office's list.", 404);
  if (booking.office !== office) throw new BoardError("That booking belongs to the other office.", 409);

  if (office !== "mesa") {
    return repo.setStatus(bookingId, "moved_to_in_person");
  }

  const names = splitPersonName(booking.name);
  const recruiters = (await getRepository().read()).recruiters;
  const created = await getIecRepository().create({
    firstName: names.firstName,
    lastName: names.lastName,
    phone: formatUsPhone(booking.phone),
    email: booking.email,
    office: "mesa",
    positionType: "other",
    position: "Phone interview follow-up",
    recruiterId: mesaRecruiterId(recruiters),
    notes: [`Phone interview ${booking.slotStart}`, booking.notes].filter(Boolean).join(" · "),
    source: "pipeline",
    doNotAutoText: true,
    acknowledgePriorSubmit: true,
  });

  try {
    const pipeline = getPipelineRepository();
    const existing = (await pipeline.read()).people.find((person) => person.phone === booking.phone);
    const saved = existing
      ? { person: existing }
      : await pipeline.upsert(
          {
            firstName: names.firstName,
            lastName: names.lastName,
            phone: booking.phone,
            email: booking.email,
            office: "mesa",
            source: booking.source,
            notes: booking.notes,
          },
          { source: booking.source },
        );
    await pipeline.markMoved(saved.person.id, created.candidate.id);
  } catch {
    // Pipeline handoff is best-effort; the IEC interview record is the source of truth.
  }

  if (getClient("iec").office !== "mesa") {
    throw new BoardError("IEC interviews stay on Mesa.");
  }

  return repo.setStatus(bookingId, "moved_to_in_person", { iecCandidateId: created.candidate.id });
}

export async function attachBookingViews(office: OfficeId, bookings: PhoneBooking[]) {
  const { formatSlotLabel, sourceLabel } = await import("./schedule");
  return Promise.all(
    bookings.map(async (booking) => ({
      ...booking,
      phoneLabel: formatUsPhone(booking.phone),
      slotLabel: formatSlotLabel(booking.slotStart),
      sourceLabel: sourceLabel(booking.source),
      submittedBefore: await submittedBeforeForOffice(office, booking.phone),
    })),
  );
}

export async function zipStorePresent(office: OfficeId): Promise<boolean> {
  const blob = await readZipBlob(office);
  return Boolean(blob);
}

/** Test helper: read a local zip file if PR #20 wrote one. */
export async function readZipApplicantsForTests(office: OfficeId): Promise<ZipApplicantRow[]> {
  const blob = await readJsonFile(zipFilePath(office), { applicants: [] as ZipApplicantRow[] }, (raw) => {
    if (!raw || typeof raw !== "object") return { applicants: [] as ZipApplicantRow[] };
    const value = raw as ZipOfficeBlob;
    return { applicants: Array.isArray(value.applicants) ? value.applicants : [] };
  });
  return blob.applicants ?? [];
}
