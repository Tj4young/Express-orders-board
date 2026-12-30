import { filterPipeline } from "@/lib/iecPipeline";
import { priorForPersonFromEntries } from "@/lib/iecPrior";
import { getPipelineRepository } from "@/lib/iecPipelineStore";
import { getIecRepository } from "@/lib/iecStore";
import type { PipelineTab } from "@/lib/iecPipelineTypes";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const tab = (url.searchParams.get("tab") ?? "all") as PipelineTab | "all";
    const query = url.searchParams.get("q") ?? "";
    const state = await getPipelineRepository().read();
    const history = (await getIecRepository().readPriorIndex()).entries;
    const people = filterPipeline(state.people, { tab, query }).map((person) => ({
      ...person,
      prior: priorForPersonFromEntries(history, person),
    }));
    const counts = {
      active: filterPipeline(state.people, { tab: "active" }).length,
      interested: filterPipeline(state.people, { tab: "interested" }).length,
      not_interested: filterPipeline(state.people, { tab: "not_interested" }).length,
      no_reply: filterPipeline(state.people, { tab: "no_reply" }).length,
    };
    return ok({ people, counts, queuedBulk: state.queuedBulk, updatedAt: state.updatedAt });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as Record<string, unknown>;
    const history = (await getIecRepository().readPriorIndex()).entries;
    const prior = priorForPersonFromEntries(history, {
      phone: typeof body.phone === "string" ? body.phone : "",
      firstName: typeof body.firstName === "string" ? body.firstName : "",
      lastName: typeof body.lastName === "string" ? body.lastName : "",
    });
    if (prior && body.acknowledgePriorSubmit !== true) {
      const { BoardError } = await import("@/lib/board");
      throw new BoardError(`${prior.message}. Check Submit anyway to continue.`, 409);
    }
    const result = await getPipelineRepository().upsert(body, { source: "staff" });
    return ok(result, result.created ? 201 : 200);
  } catch (error) {
    return fail(error);
  }
}
