import { sendDueEventMessages } from "@/lib/iecSend";
import { getIecRepository } from "@/lib/iecStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const before = (await getIecRepository().read()).candidates.find((item) => item.id === id) ?? null;
    const result = await getIecRepository().update(id, await readJson(request));
    const candidate = await sendDueEventMessages(before, result.candidate);
    return ok({ ...result, candidate });
  } catch (error) {
    return fail(error);
  }
}
