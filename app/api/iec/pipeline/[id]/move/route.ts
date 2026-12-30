import { BoardError } from "@/lib/board";
import { getPipelineRepository } from "@/lib/iecPipelineStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as { candidateId?: unknown };
    if (typeof body.candidateId !== "string" || !body.candidateId) {
      throw new BoardError("Save the interview candidate first.");
    }
    const person = await getPipelineRepository().markMoved(id, body.candidateId);
    return ok({ person });
  } catch (error) {
    return fail(error);
  }
}
