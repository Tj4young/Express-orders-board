import { BoardError } from "@/lib/board";
import { fail, ok } from "@/lib/http";
import { requireZipImportAuth } from "@/lib/zipAuth";
import { importZipApplicants, parseZipImportPayload } from "@/lib/zipImport";
import { getZipRepository } from "@/lib/zipStore";
import { randomUUID } from "crypto";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireZipImportAuth(request);
    const raw = await request.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      throw new BoardError("Send JSON with office and applicants.");
    }
    const payload = parseZipImportPayload(parsed);
    const url = new URL(request.url);
    const dryRun = payload.dryRun || url.searchParams.get("dryRun") === "true";
    const repo = getZipRepository(payload.office);
    const current = await repo.read();
    const imported = importZipApplicants(current, payload.applicants, { now: new Date(), id: () => randomUUID() }, dryRun);
    if (!dryRun) await repo.write(imported.state);
    return ok(imported.result);
  } catch (error) {
    return fail(error);
  }
}
