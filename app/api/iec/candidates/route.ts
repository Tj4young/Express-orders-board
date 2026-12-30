import { paginateCandidates, parseListFilters, todayPhoenix } from "@/lib/iec";
import { attachPriorSummaries } from "@/lib/iecPrior";
import { sendDueEventMessages } from "@/lib/iecSend";
import { getIecRepository } from "@/lib/iecStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const search = new URL(request.url).searchParams;
    const filters = parseListFilters(search);
    const repo = getIecRepository();
    const state = await repo.read();
    const paginate = search.has("page") || search.has("window") || search.has("pageSize") || search.has("q");
    if (!paginate) {
      return ok({
        candidates: attachPriorSummaries(await repo.list(filters), state.candidates),
        updatedAt: state.updatedAt,
      });
    }
    const page = paginateCandidates(state.candidates, { ...filters, window: filters.window ?? "recent" }, todayPhoenix());
    return ok({
      ...page,
      candidates: attachPriorSummaries(page.candidates, state.candidates),
      statsCandidates: page.statsCandidates,
      upcoming: attachPriorSummaries(page.upcoming, state.candidates),
      dates: page.dates,
      updatedAt: state.updatedAt,
    });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as Record<string, unknown>;
    const result = await getIecRepository().create({ ...body, office: "mesa" });
    const candidate = await sendDueEventMessages(null, result.candidate);
    return ok({ ...result, candidate }, 201);
  } catch (error) {
    return fail(error);
  }
}
