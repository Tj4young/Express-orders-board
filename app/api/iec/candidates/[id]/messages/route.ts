import { getIecRepository } from "@/lib/iecStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const result = await getIecRepository().updateMessage(id, await readJson(request));
    return ok(result);
  } catch (error) {
    return fail(error);
  }
}
