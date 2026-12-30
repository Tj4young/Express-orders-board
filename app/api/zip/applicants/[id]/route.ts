import { BoardError } from "@/lib/board";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { parseOfficeId } from "@/lib/zipApplicants";
import { markZipApplicantNotAFit, moveZipApplicantToInquiries, moveZipApplicantToPipeline } from "@/lib/zipPipeline";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as { office?: unknown; action?: unknown; movedBy?: unknown };
    const office = parseOfficeId(body.office);
    if (body.action === "move_to_inquiries") {
      return ok({ applicant: await moveZipApplicantToInquiries(office, id, body.movedBy) });
    }
    if (body.action === "send_to_iec") {
      return ok({ applicant: await moveZipApplicantToPipeline(office, id) });
    }
    if (body.action === "not_a_fit") {
      return ok({ applicant: await markZipApplicantNotAFit(office, id) });
    }
    throw new BoardError("Choose Move to Inquiries, Send to IEC, or Not a fit.");
  } catch (error) {
    return fail(error);
  }
}
