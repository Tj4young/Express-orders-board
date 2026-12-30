import { paginateCandidates, parseListFilters, todayPhoenix } from "@/lib/iec";
import { attachPriorFromEntries, attachPriorSummaries } from "@/lib/iecPrior";
import { sendDueEventMessages } from "@/lib/iecSend";
import { getIecRepository } from "@/lib/iecStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const search = new URL(request.url).searchParams;
    const filters = parseListFilters(search);
    const repo = getIecRepository();
    const paginate = search.has("page") || search.has("window") || search.has("pageSize") || search.has("q");
    const window = filters.window ?? (paginate ? "recent" : undefined);
    const historyWindow = window === "history" || window === "past" || window === "all" || window === "recent";

    if (!paginate) {
      const state = await repo.read();
      return ok({
        candidates: attachPriorSummaries(await repo.list(filters), state.candidates),
        updatedAt: state.updatedAt,
      });
    }

    if (!historyWindow && (window === "upcoming" || !window)) {
      const [summary, index] = await Promise.all([repo.readSummary(), repo.readPriorIndex()]);
      const page = paginateCandidates(summary.candidates, { ...filters, window: "upcoming" }, todayPhoenix());
      return ok({
        ...page,
        candidates: attachPriorFromEntries(page.candidates, index.entries),
        statsCandidates: page.statsCandidates,
        upcoming: attachPriorFromEntries(page.upcoming, index.entries),
        dates: page.dates,
        updatedAt: summary.updatedAt,
      });
    }

    const state = await repo.read();
    const page = paginateCandidates(state.candidates, { ...filters, window: filters.window ?? "recent" }, todayPhoenix());
    const index = await repo.readPriorIndex();
    return ok({
      ...page,
      candidates: attachPriorFromEntries(page.candidates, index.entries),
      statsCandidates: page.statsCandidates,
      upcoming: attachPriorFromEntries(page.upcoming, index.entries),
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
