import "server-only";

import { BoardError } from "./board";
import { getClient } from "./clientConfig";
import { getOfficePipelineRepository } from "./iecPipelineStore";
import { getIecRepository } from "./iecStore";
import type { OfficeId } from "./types";
import { splitApplicantName } from "./zipApplicants";
import { getZipRepository } from "./zipStore";
import type { ZipApplicant } from "./zipTypes";

export function pipelineOfficeForZip(office: OfficeId): OfficeId {
  if (office === "mesa") return getClient("iec").office;
  return office;
}

export async function phonesForOffice(office: OfficeId): Promise<{ pipeline: Set<string>; interviews: Set<string> }> {
  const pipeline = await getOfficePipelineRepository(office).read();
  const interviews = office === "mesa" ? (await getIecRepository().read()).candidates : [];
  return {
    pipeline: new Set(pipeline.people.filter((person) => person.office === office).map((person) => person.phone)),
    interviews: new Set(interviews.filter((candidate) => candidate.office === office).map((candidate) => candidate.phone)),
  };
}

export async function moveZipApplicantToPipeline(office: OfficeId, id: string): Promise<ZipApplicant> {
  const zip = getZipRepository(office);
  const state = await zip.read();
  const applicant = state.applicants.find((item) => item.id === id);
  if (!applicant) throw new BoardError("That applicant is not on this office's ZipRecruiter list.", 404);
  if (applicant.office !== office) throw new BoardError("That applicant belongs to the other office.", 409);
  if (applicant.status === "not_a_fit") throw new BoardError("That applicant is marked not a fit.");

  const names = splitApplicantName(applicant.name);
  const pipelineOffice = pipelineOfficeForZip(office);
  const saved = await getOfficePipelineRepository(pipelineOffice).upsert(
    {
      firstName: names.firstName,
      lastName: names.lastName,
      phone: applicant.phone,
      email: applicant.email,
      office: pipelineOffice,
      positionInterest: applicant.jobTitle,
      source: "ziprecruiter",
      notes: [applicant.jobTitle, applicant.location, applicant.jobId ? `Job ${applicant.jobId}` : ""]
        .filter(Boolean)
        .join(" · "),
    },
    { source: "ziprecruiter", doNotAutoText: true },
  );

  const interviews = pipelineOffice === "mesa" ? (await getIecRepository().read()).candidates : [];
  const inInterview = interviews.some((candidate) => candidate.phone === applicant.phone && candidate.office === pipelineOffice);
  return zip.setStatus(id, inInterview ? "moved_to_interview" : "moved_to_pipeline", {
    pipelinePersonId: saved.person.id,
  });
}

export async function markZipApplicantNotAFit(office: OfficeId, id: string): Promise<ZipApplicant> {
  return getZipRepository(office).setStatus(id, "not_a_fit");
}
