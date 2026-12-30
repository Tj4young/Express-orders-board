import { generateOpenSlots, parseDaysParam, parseOfficeId } from "@/lib/schedule";
import { requireSchedulerOrPasscode } from "@/lib/scheduleAuth";
import { getScheduleRepository } from "@/lib/scheduleStore";
import { fail, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireSchedulerOrPasscode(request);
    const url = new URL(request.url);
    const office = parseOfficeId(url.searchParams.get("office"));
    const days = parseDaysParam(url.searchParams.get("days"));
    const state = await getScheduleRepository(office).read();
    const slots = generateOpenSlots(state, { now: new Date(), days });
    return ok({
      office,
      days,
      timezone: "America/Phoenix",
      slotMinutes: state.config.slotMinutes,
      slots,
    });
  } catch (error) {
    return fail(error);
  }
}
