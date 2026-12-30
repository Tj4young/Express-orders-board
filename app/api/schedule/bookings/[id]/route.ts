import { BoardError } from "@/lib/board";
import { fail, ok, readJson, requireEditor } from "@/lib/http";
import { parseOfficeId } from "@/lib/schedule";
import { moveBookingToInPerson } from "@/lib/scheduleLinks";
import { getScheduleRepository } from "@/lib/scheduleStore";
import type { BookingStatus } from "@/lib/scheduleTypes";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const STAFF_STATUSES: BookingStatus[] = ["completed", "no_answer", "not_a_fit", "cancelled"];

export async function POST(request: Request, context: Context) {
  try {
    requireEditor(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as { office?: unknown; action?: unknown };
    const office = parseOfficeId(body.office);
    if (body.action === "move_to_in_person") {
      return ok({ booking: await moveBookingToInPerson(office, id) });
    }
    if (typeof body.action === "string" && STAFF_STATUSES.includes(body.action as BookingStatus)) {
      const booking = await getScheduleRepository(office).setStatus(id, body.action as BookingStatus);
      return ok({ booking });
    }
    throw new BoardError("Choose Completed, No answer, Move to in-person interview, or Not a fit.");
  } catch (error) {
    return fail(error);
  }
}
