import { BoardError } from "@/lib/board";
import { parseBookingLookup, parseOfficeId, parseSlotStart } from "@/lib/schedule";
import { requireSchedulerOrPasscode } from "@/lib/scheduleAuth";
import { linkZipApplicantBooking } from "@/lib/scheduleLinks";
import { getScheduleRepository } from "@/lib/scheduleStore";
import { fail, ok, readJson } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireSchedulerOrPasscode(request);
    const body = (await readJson(request)) as {
      office?: unknown;
      bookingId?: unknown;
      id?: unknown;
      phone?: unknown;
      slotStart?: unknown;
      currentSlotStart?: unknown;
      nextSlotStart?: unknown;
    };
    const office = parseOfficeId(body.office);
    const bookingId =
      typeof body.bookingId === "string" ? body.bookingId.trim() : typeof body.id === "string" ? body.id.trim() : "";
    const nextSlot = parseSlotStart(body.nextSlotStart ?? (bookingId ? body.slotStart : body.nextSlotStart));
    const lookup = parseBookingLookup(
      {
        office,
        bookingId,
        phone: body.phone,
        slotStart: body.currentSlotStart ?? (bookingId ? "" : body.slotStart),
      },
      office,
    );
    if (!lookup.bookingId && !(lookup.phone && lookup.slotStart)) {
      throw new BoardError("Send a booking id, or a phone and the current slot start.");
    }
    const booking = await getScheduleRepository(office).reschedule(
      lookup.bookingId ? { bookingId: lookup.bookingId } : { phone: lookup.phone, slotStart: lookup.slotStart },
      nextSlot,
    );
    await linkZipApplicantBooking(booking);
    return ok({ booking });
  } catch (error) {
    return fail(error);
  }
}
