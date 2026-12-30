import { BoardError } from "@/lib/board";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { bookInquiry, moveInquiryToPipeline } from "@/lib/inquiryActions";
import { getInquiryRepository } from "@/lib/inquiryStore";
import { parseOfficeId } from "@/lib/schedule";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as {
      office?: unknown;
      action?: unknown;
      author?: unknown;
      text?: unknown;
      slotStart?: unknown;
    };
    const office = parseOfficeId(body.office);
    const repo = getInquiryRepository(office);
    if (body.action === "note") {
      const inquiry = await repo.addNote(id, {
        author: typeof body.author === "string" ? body.author : "",
        text: typeof body.text === "string" ? body.text : "",
      });
      return ok({ inquiry });
    }
    if (body.action === "book") {
      if (typeof body.slotStart !== "string") throw new BoardError("Choose an interview slot.");
      return ok(await bookInquiry(office, id, body.slotStart));
    }
    if (body.action === "not_interested") {
      return ok({ inquiry: await repo.setStatus(id, "not_interested") });
    }
    if (body.action === "not_a_fit") {
      return ok({ inquiry: await repo.setStatus(id, "not_a_fit") });
    }
    if (body.action === "move_to_pipeline") {
      return ok({ inquiry: await moveInquiryToPipeline(office, id) });
    }
    throw new BoardError("Choose Book, Not interested, Not a fit, Move to pipeline, or add a note.");
  } catch (error) {
    return fail(error);
  }
}
