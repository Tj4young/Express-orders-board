import { parseOfficeId } from "@/lib/schedule";
import { getScheduleRepository } from "@/lib/scheduleStore";
import { fail, ok, readJson, requireEditor } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEditor(request);
    const office = parseOfficeId(new URL(request.url).searchParams.get("office"));
    const state = await getScheduleRepository(office).read();
    return ok({ office, config: state.config });
  } catch (error) {
    return fail(error);
  }
}

export async function PUT(request: Request) {
  try {
    requireEditor(request);
    const body = (await readJson(request)) as { office?: unknown };
    const office = parseOfficeId(body.office);
    const config = await getScheduleRepository(office).saveConfig(body);
    return ok({ office, config });
  } catch (error) {
    return fail(error);
  }
}
