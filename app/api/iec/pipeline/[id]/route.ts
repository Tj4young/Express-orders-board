import { getPipelineRepository } from "@/lib/iecPipelineStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const person = await getPipelineRepository().update(id, (await readJson(request)) as Record<string, unknown>);
    return ok({ person });
  } catch (error) {
    return fail(error);
  }
}
