import {
  candidateStage,
  matchesSearch,
  parseCandidateInput,
  upcomingIecInterviewDays,
} from "../iec";
import { readIecInfo } from "../iecInfoStore";
import { getIecRepository } from "../iecStore";
import { getRepository } from "../store";
import type { IecCandidate, IecStage } from "../iecTypes";
import type { IecAdapter, IecCandidateView } from "./types";

const STAGES: IecStage[] = [
  "express_scheduled",
  "iec_scheduled",
  "confirmed",
  "not_confirmed",
  "hired",
  "not_selected",
  "no_show",
  "withdrew",
  "start_confirmed",
];

function asView(candidate: IecCandidate): IecCandidateView {
  return {
    id: candidate.id,
    firstName: candidate.firstName,
    lastName: candidate.lastName,
    phone: candidate.phone,
    email: candidate.email,
    office: candidate.office,
    positionType: candidate.positionType,
    position: candidate.position,
    payRate: candidate.payRate,
    recruiterId: candidate.recruiterId,
    expressInterviewDate: candidate.expressInterviewDate,
    expressInterviewTime: candidate.expressInterviewTime,
    iecInterviewDate: candidate.iecInterviewDate,
    iecInterviewTime: candidate.iecInterviewTime,
    confirmationStatus: candidate.confirmationStatus,
    outcome: candidate.outcome,
    stage: candidateStage(candidate),
    hireDetails: candidate.hireDetails,
    notes: candidate.notes,
  };
}

/**
 * IEC tools use the merged IEC store and info libs.
 * Writes go through the repository so validation stays the same as the IEC page.
 * This adapter never calls the texting helpers.
 */
export async function loadIecAdapter(): Promise<IecAdapter | null> {
  return {
    async listCandidates(filters = {}) {
      const repo = getIecRepository();
      const stage = STAGES.includes(filters.stage as IecStage) ? (filters.stage as IecStage) : undefined;
      const listed = await repo.list({
        office: filters.office === "tempe" || filters.office === "mesa" ? filters.office : undefined,
        iecDate: filters.iecDate,
        stage,
      });
      return listed
        .filter((candidate) => matchesSearch(candidate, filters.query ?? ""))
        .filter((candidate) =>
          filters.confirmationStatus ? candidate.confirmationStatus === filters.confirmationStatus : true,
        )
        .map(asView);
    },
    upcomingInterviewDays(fromIsoDate, count = 8) {
      return upcomingIecInterviewDays(fromIsoDate, count);
    },
    async getInfo() {
      const info = await readIecInfo();
      return { ...info };
    },
    async createCandidate(body) {
      const recruiters = (await getRepository().read()).recruiters;
      parseCandidateInput(body, recruiters);
      const created = await getIecRepository().create(body);
      return asView(created.candidate);
    },
    async updateCandidate(id, body) {
      const updated = await getIecRepository().update(id, body);
      return asView(updated.candidate);
    },
  };
}
