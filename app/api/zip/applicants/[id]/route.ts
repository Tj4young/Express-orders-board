import { BoardError } from "@/lib/board";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { parseOfficeId } from "@/lib/zipApplicants";
import { markZipApplicantNotAFit, moveZipApplicantToPipeline } from "@/lib/zipPipeline";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as { office?: unknown; action?: unknown };
    const office = parseOfficeId(body.office);
    if (body.action === "move_to_pipeline") {
      return ok({ applicant: await moveZipApplicantToPipeline(office, id) });
    }
    if (body.action === "not_a_fit") {
      return ok({ applicant: await markZipApplicantNotAFit(office, id) });
    }
    throw new BoardError("Choose Move to pipeline or Not a fit.");
  } catch (error) {
    return fail(error);
  }
}
