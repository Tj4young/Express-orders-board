import { filterPipeline } from "@/lib/iecPipeline";
import { getPipelineRepository } from "@/lib/iecPipelineStore";
import type { PipelineTab } from "@/lib/iecPipelineTypes";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const tab = (url.searchParams.get("tab") ?? "all") as PipelineTab | "all";
    const query = url.searchParams.get("q") ?? "";
    const state = await getPipelineRepository().read();
    const people = filterPipeline(state.people, { tab, query });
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
    const result = await getPipelineRepository().upsert(await readJson(request), { source: "staff" });
    return ok(result, result.created ? 201 : 200);
  } catch (error) {
    return fail(error);
  }
}
