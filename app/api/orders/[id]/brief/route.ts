import { fail, ok, requireEditor } from "@/lib/http";
import { getOrderBrief } from "@/lib/orderBriefService";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const url = new URL(request.url);
    const refresh = url.searchParams.get("refresh") === "1";
    return ok(await getOrderBrief(id, url.searchParams.get("office"), refresh));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const url = new URL(request.url);
    return ok(await getOrderBrief(id, url.searchParams.get("office"), true));
  } catch (error) {
    return fail(error);
  }
}
