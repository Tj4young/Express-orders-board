import { formatSlotLabel, parseBookInput, parseOfficeId } from "@/lib/schedule";
import { requireSchedulerToken } from "@/lib/scheduleAuth";
import { linkZipApplicantBooking } from "@/lib/scheduleLinks";
import { getScheduleRepository } from "@/lib/scheduleStore";
import { fail, ok, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireSchedulerToken(request);
    const body = await readJson(request);
    const input = parseBookInput(body);
    parseOfficeId(input.office);
    const result = await getScheduleRepository(input.office).book(input);
    await linkZipApplicantBooking(result.booking);
    return ok(
      {
        booking: result.booking,
        created: result.created,
        label: formatSlotLabel(result.booking.slotStart),
      },
      result.created ? 201 : 200,
    );
  } catch (error) {
    return fail(error);
  }
}
