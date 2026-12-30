import { requireEditor, fail, ok } from "@/lib/http";
import { parseOfficeId, phoenixDayOfSlot } from "@/lib/schedule";
import { attachBookingViews } from "@/lib/scheduleLinks";
import { getScheduleRepository } from "@/lib/scheduleStore";
import { addDays, formatPhoenixISODate, startOfPhoenixWeek } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireEditor(request);
    const url = new URL(request.url);
    const office = parseOfficeId(url.searchParams.get("office"));
    const range = url.searchParams.get("range") === "week" ? "week" : "today";
    const now = new Date();
    const today = formatPhoenixISODate(now);
    const weekStart = startOfPhoenixWeek(now);
    const weekEnd = addDays(weekStart, 6);
    const state = await getScheduleRepository(office).read();
    const bookings = state.bookings
      .filter((booking) => booking.status !== "cancelled")
      .filter((booking) => {
        const day = phoenixDayOfSlot(booking.slotStart);
        if (range === "today") return day === today;
        return day >= weekStart && day <= weekEnd;
      })
      .sort((a, b) => a.slotStart.localeCompare(b.slotStart) || a.name.localeCompare(b.name));
    return ok({
      office,
      range,
      today,
      weekStart,
      weekEnd,
      config: state.config,
      bookings: await attachBookingViews(office, bookings),
      updatedAt: state.updatedAt,
    });
  } catch (error) {
    return fail(error);
  }
}
