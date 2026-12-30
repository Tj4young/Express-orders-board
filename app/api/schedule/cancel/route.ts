import { BoardError } from "@/lib/board";
import { parseBookingLookup, parseOfficeId } from "@/lib/schedule";
import { requireSchedulerToken } from "@/lib/scheduleAuth";
import { getScheduleRepository } from "@/lib/scheduleStore";
import { fail, ok, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireSchedulerToken(request);
    const body = (await readJson(request)) as { office?: unknown };
    const office = parseOfficeId(body.office);
    const lookup = parseBookingLookup(body, office);
    if (!lookup.bookingId && !(lookup.phone && lookup.slotStart)) {
      throw new BoardError("Send a booking id, or a phone and slot start.");
    }
    const booking = await getScheduleRepository(office).cancel(lookup);
    return ok({ booking });
  } catch (error) {
    return fail(error);
  }
}
