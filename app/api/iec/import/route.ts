import { BoardError } from "@/lib/board";
import { importCandidates, importPipelineRows, parseImportPayload, type ImportKind } from "@/lib/iecImport";
import { getPipelineRepository } from "@/lib/iecPipelineStore";
import { getIecRepository } from "@/lib/iecStore";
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
    const clock = { now: new Date(), id: () => randomUUID() };

    if (kind === "pipeline") {
      const repo = getPipelineRepository();
      const candidates = await getIecRepository().read();
      const existing = new Set(candidates.candidates.map((item) => item.phone));
      const current = await repo.read();
      const imported = importPipelineRows(current, parsed.rows, clock, dryRun, existing);
      if (!dryRun) await repo.write(imported.state);
      return ok(imported.result);
    }

    const recruiters = (await getRepository().read()).recruiters;
    const repo = getIecRepository();
    const current = await repo.read();
    const imported = importCandidates(current, parsed.rows, recruiters, clock, dryRun);
    if (!dryRun) await repo.writeState(imported.state);
    return ok(imported.result);
  } catch (error) {
    return fail(error);
  }
}
