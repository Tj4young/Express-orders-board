import { parseListFilters } from "@/lib/iec";
import { sendDueEventMessages } from "@/lib/iecSend";
import { getIecRepository } from "@/lib/iecStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const filters = parseListFilters(new URL(request.url).searchParams);
    const repo = getIecRepository();
    const state = await repo.read();
    return ok({
      candidates: await repo.list(filters),
      updatedAt: state.updatedAt,
    });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const result = await getIecRepository().create(await readJson(request));
    const candidate = await sendDueEventMessages(null, result.candidate);
    return ok({ ...result, candidate }, 201);
  } catch (error) {
    return fail(error);
  }
}
