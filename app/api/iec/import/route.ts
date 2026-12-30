import { BoardError } from "@/lib/board";
import { importCandidates, importPipelineRows, parseImportPayload, type ImportKind } from "@/lib/iecImport";
import { getPipelineRepository } from "@/lib/iecPipelineStore";
import { getIecRepository } from "@/lib/iecStore";
import { priorForPerson } from "@/lib/iecPrior";
import { requireImportAuth } from "@/lib/importAuth";
import { getRepository } from "@/lib/store";
import { fail, ok } from "@/lib/http";
import { randomUUID } from "crypto";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireImportAuth(request);
    const raw = await request.text();
    const parsed = parseImportPayload(raw, request.headers.get("content-type") ?? "");
    const url = new URL(request.url);
    const kind = (parsed.kind ?? url.searchParams.get("kind") ?? "candidates") as ImportKind;
    if (kind !== "candidates" && kind !== "pipeline") throw new BoardError("Choose candidates or pipeline.");
    const dryRun = parsed.dryRun || url.searchParams.get("dryRun") === "true";
    const acknowledgePriorSubmit =
      url.searchParams.get("acknowledgePriorSubmit") === "true" ||
      (raw.trim().startsWith("{") && (JSON.parse(raw) as { acknowledgePriorSubmit?: unknown }).acknowledgePriorSubmit === true);
    const clock = { now: new Date(), id: () => randomUUID() };

    if (kind === "pipeline") {
      const repo = getPipelineRepository();
      const candidates = await getIecRepository().read();
      const existing = new Set(candidates.candidates.map((item) => item.phone));
      const current = await repo.read();
      const imported = importPipelineRows(current, parsed.rows, clock, dryRun, existing);
      const previouslySubmitted = imported.result.preview.flatMap((row) => {
        const prior = priorForPerson(candidates.candidates, {
          phone: row.phone,
          firstName: row.firstName,
          lastName: row.lastName,
        });
        return prior ? [{ ...row, prior: prior.message }] : [];
      });
      if (!dryRun && previouslySubmitted.length > 0 && !acknowledgePriorSubmit) {
        throw new BoardError("Some rows were submitted to IEC before. Re-run with acknowledgePriorSubmit true.", 409);
      }
      if (!dryRun) await repo.write(imported.state);
      return ok({ ...imported.result, previouslySubmitted });
    }

    const recruiters = (await getRepository().read()).recruiters;
    const repo = getIecRepository();
    const current = await repo.read();
    const imported = importCandidates(current, parsed.rows, recruiters, clock, dryRun);
    const previouslySubmitted = imported.result.preview.flatMap((row) => {
      if (row.action === "update") return [];
      const prior = priorForPerson(current.candidates, {
        phone: row.phone,
        firstName: row.firstName,
        lastName: row.lastName,
      });
      return prior ? [{ ...row, prior: prior.message }] : [];
    });
    if (!dryRun && previouslySubmitted.length > 0 && !acknowledgePriorSubmit) {
      throw new BoardError("Some rows were submitted to IEC before. Re-run with acknowledgePriorSubmit true.", 409);
    }
    if (!dryRun) await repo.writeState(imported.state);
    return ok({ ...imported.result, previouslySubmitted });
  } catch (error) {
    return fail(error);
  }
}
