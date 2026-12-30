import { BoardError } from "./board";
import { normalizeUsPhone } from "./iec";
import { isOfficeId } from "./officeMemory";
import {
  addDays,
  formatPhoenixISODate,
  isValidISODate,
  phoenixWeekday,
} from "./time";
import type { OfficeId } from "./types";
import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_STATUSES,
  DEFAULT_SCHEDULE_CONFIG,
  SCHEDULE_SOURCES,
  SOURCE_LABELS,
  type BookingStatus,
  type OfficeScheduleConfig,
  type OfficeScheduleState,
  type OpenSlot,
  type PhoneBooking,
  type ScheduleSource,
} from "./scheduleTypes";

const TZ = "America/Phoenix";
const PHOENIX_OFFSET = "-07:00";
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_LOOKAHEAD_DAYS = 21;

export type Clock = {
  now: Date;
  id: () => string;
};

export function parseOfficeId(value: unknown): OfficeId {
  if (typeof value !== "string" || !isOfficeId(value)) throw new BoardError("Choose Tempe or Mesa.");
  return value;
}

export function scheduleRedisKey(office: OfficeId): string {
  return `express-phone-interviews:v1:${office}`;
}

export function scheduleLockKey(office: OfficeId): string {
  return `express-phone-interviews:lock:${office}`;
}

export function createInitialScheduleState(office: OfficeId, now = new Date()): OfficeScheduleState {
  return {
    schemaVersion: 1,
    office,
    config: { ...DEFAULT_SCHEDULE_CONFIG, availableDays: [...DEFAULT_SCHEDULE_CONFIG.availableDays], blackoutDates: [] },
    bookings: [],
    updatedAt: now.toISOString(),
  };
}

function text(value: unknown, label: string, max: number, required: boolean): string {
  if (typeof value !== "string") {
    if (!required) return "";
    throw new BoardError(`Enter a ${label.toLowerCase()}.`);
  }
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    if (!required) return "";
    throw new BoardError(`Enter a ${label.toLowerCase()}.`);
  }
  if (trimmed.length > max) throw new BoardError(`${label} needs to be ${max} characters or fewer.`);
  return trimmed;
}

function parseEmail(value: unknown): string {
  const email = text(value, "Email", 120, false).toLowerCase();
  if (!email) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BoardError("Enter a valid email, or leave it blank.");
  return email;
}

function parseTime(value: unknown, label: string): string {
  if (typeof value !== "string" || !TIME_RE.test(value.trim())) {
    throw new BoardError(`${label} needs to look like 09:00.`);
  }
  return value.trim();
}

function minutesOf(hhmm: string): number {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return hours * 60 + minutes;
}

function hhmmFromMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** Phoenix has no DST, so a wall time is always UTC-7. */
export function phoenixWallTimeToUtc(isoDate: string, hhmm: string): Date {
  return new Date(`${isoDate}T${hhmm}:00.000${PHOENIX_OFFSET}`);
}

export function phoenixWeekdayIndex(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function formatSlotLabel(slotStart: string | Date): string {
  const date = typeof slotStart === "string" ? new Date(slotStart) : slotStart;
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(date);
  const month = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "numeric" }).format(date);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: TZ, day: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${weekday} ${month}/${day} ${time}`;
}

export function parseScheduleConfig(body: unknown, current = DEFAULT_SCHEDULE_CONFIG): OfficeScheduleConfig {
  if (!body || typeof body !== "object") throw new BoardError("Missing scheduler settings.");
  const raw = body as Record<string, unknown>;
  const daysRaw = raw.availableDays ?? current.availableDays;
  if (!Array.isArray(daysRaw) || daysRaw.length === 0) throw new BoardError("Pick at least one available day.");
  const availableDays = [...new Set(daysRaw.map((day) => Number(day)))].sort((a, b) => a - b);
  if (availableDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new BoardError("Available days must be Sunday through Saturday.");
  }
  const startTime = parseTime(raw.startTime ?? current.startTime, "Start time");
  const endTime = parseTime(raw.endTime ?? current.endTime, "End time");
  if (minutesOf(endTime) <= minutesOf(startTime)) throw new BoardError("End time must be after start time.");
  const slotMinutes = Number(raw.slotMinutes ?? current.slotMinutes);
  if (!Number.isInteger(slotMinutes) || slotMinutes < 5 || slotMinutes > 120) {
    throw new BoardError("Slot length must be between 5 and 120 minutes.");
  }
  if ((minutesOf(endTime) - minutesOf(startTime)) % slotMinutes !== 0) {
    throw new BoardError("The open hours need to divide evenly into the slot length.");
  }
  const maxBookingsPerSlot = Number(raw.maxBookingsPerSlot ?? current.maxBookingsPerSlot);
  if (!Number.isInteger(maxBookingsPerSlot) || maxBookingsPerSlot < 1 || maxBookingsPerSlot > 8) {
    throw new BoardError("Max bookings per slot must be between 1 and 8.");
  }
  const blackoutRaw = raw.blackoutDates ?? current.blackoutDates;
  if (!Array.isArray(blackoutRaw)) throw new BoardError("Blackout dates must be a list.");
  const blackoutDates = [...new Set(blackoutRaw.map((value) => String(value).trim()).filter(Boolean))].sort();
  if (blackoutDates.some((day) => !isValidISODate(day))) throw new BoardError("Enter blackout dates as YYYY-MM-DD.");
  return { availableDays, startTime, endTime, slotMinutes, maxBookingsPerSlot, blackoutDates };
}

export function normalizeScheduleConfig(raw: unknown): OfficeScheduleConfig {
  try {
    return parseScheduleConfig(raw ?? DEFAULT_SCHEDULE_CONFIG, DEFAULT_SCHEDULE_CONFIG);
  } catch {
    return {
      ...DEFAULT_SCHEDULE_CONFIG,
      availableDays: [...DEFAULT_SCHEDULE_CONFIG.availableDays],
      blackoutDates: [],
    };
  }
}

export function isActiveBooking(booking: PhoneBooking): boolean {
  return ACTIVE_BOOKING_STATUSES.includes(booking.status);
}

export function bookingsForSlot(bookings: PhoneBooking[], slotStart: string): PhoneBooking[] {
  return bookings.filter((booking) => booking.slotStart === slotStart && isActiveBooking(booking));
}

export function slotStartsOnDay(isoDate: string, config: OfficeScheduleConfig): string[] {
  if (!isValidISODate(isoDate)) return [];
  if (!config.availableDays.includes(phoenixWeekdayIndex(isoDate))) return [];
  if (config.blackoutDates.includes(isoDate)) return [];
  const starts: string[] = [];
  const start = minutesOf(config.startTime);
  const end = minutesOf(config.endTime);
  for (let minute = start; minute + config.slotMinutes <= end; minute += config.slotMinutes) {
    starts.push(phoenixWallTimeToUtc(isoDate, hhmmFromMinutes(minute)).toISOString());
  }
  return starts;
}

export function generateOpenSlots(
  state: OfficeScheduleState,
  options: { now: Date; days: number },
): OpenSlot[] {
  const days = Math.min(Math.max(Math.floor(options.days) || 3, 1), MAX_LOOKAHEAD_DAYS);
  const today = formatPhoenixISODate(options.now);
  const slots: OpenSlot[] = [];
  for (let offset = 0; offset < days; offset += 1) {
    const isoDate = addDays(today, offset);
    for (const slotStart of slotStartsOnDay(isoDate, state.config)) {
      if (new Date(slotStart).getTime() < options.now.getTime()) continue;
      const taken = bookingsForSlot(state.bookings, slotStart).length;
      const remaining = state.config.maxBookingsPerSlot - taken;
      if (remaining <= 0) continue;
      slots.push({ slotStart, label: formatSlotLabel(slotStart), remaining });
    }
  }
  return slots;
}

export function parseDaysParam(value: string | null): number {
  if (value == null || value === "") return 3;
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > MAX_LOOKAHEAD_DAYS) {
    throw new BoardError("Days must be a whole number from 1 to 21.");
  }
  return days;
}

export function parseSlotStart(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new BoardError("Choose a slot start time.");
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new BoardError("Choose a valid slot start time.");
  return parsed.toISOString();
}

export function parseSource(value: unknown): ScheduleSource {
  if (typeof value !== "string" || !SCHEDULE_SOURCES.includes(value as ScheduleSource)) {
    throw new BoardError("Source must be ziprecruiter, online_app, pipeline, matched_list, or text_reply.");
  }
  return value as ScheduleSource;
}

export type BookInput = {
  office: OfficeId;
  name: string;
  phone: string;
  email: string;
  source: ScheduleSource;
  sourceRef: string;
  slotStart: string;
  notes: string;
  noteThread?: PhoneBooking["noteThread"];
};

export function parseBookInput(body: unknown): BookInput {
  if (!body || typeof body !== "object") throw new BoardError("Missing booking details.");
  const raw = body as Record<string, unknown>;
  const name = text(raw.name, "Name", 80, true);
  return {
    office: parseOfficeId(raw.office),
    name,
    phone: normalizeUsPhone(raw.phone),
    email: parseEmail(raw.email),
    source: parseSource(raw.source),
    sourceRef: text(raw.sourceRef, "Source reference", 80, false),
    slotStart: parseSlotStart(raw.slotStart),
    notes: text(raw.notes, "Notes", 500, false),
    noteThread: Array.isArray(raw.noteThread)
      ? raw.noteThread.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const note = item as { id?: unknown; author?: unknown; text?: unknown; at?: unknown };
          if (typeof note.text !== "string" || !note.text.trim()) return [];
          return [
            {
              id: typeof note.id === "string" ? note.id : "",
              author: typeof note.author === "string" ? note.author : "Staff",
              text: note.text.trim().slice(0, 240),
              at: typeof note.at === "string" ? note.at : new Date().toISOString(),
            },
          ];
        })
      : undefined,
  };
}

function stamp(state: OfficeScheduleState, clock: Clock): OfficeScheduleState {
  return { ...state, updatedAt: clock.now.toISOString() };
}

function assertSlotOpen(state: OfficeScheduleState, slotStart: string, now: Date, ignoreBookingId?: string): void {
  const day = formatPhoenixISODate(new Date(slotStart));
  const allowed = slotStartsOnDay(day, state.config);
  if (!allowed.includes(slotStart)) throw new BoardError("That time is not an open interview slot.", 409);
  if (new Date(slotStart).getTime() < now.getTime()) throw new BoardError("That interview time has already passed.", 409);
  const taken = state.bookings.filter(
    (booking) => booking.slotStart === slotStart && isActiveBooking(booking) && booking.id !== ignoreBookingId,
  ).length;
  if (taken >= state.config.maxBookingsPerSlot) throw new BoardError("That interview slot is already booked.", 409);
}

export function bookSlot(
  state: OfficeScheduleState,
  input: BookInput,
  clock: Clock,
): { state: OfficeScheduleState; booking: PhoneBooking; created: boolean } {
  if (input.office !== state.office) throw new BoardError("That booking belongs to the other office.", 409);
  const existing = state.bookings.find(
    (booking) =>
      booking.phone === input.phone && booking.slotStart === input.slotStart && isActiveBooking(booking),
  );
  if (existing) return { state, booking: existing, created: false };

  assertSlotOpen(state, input.slotStart, clock.now);
  const now = clock.now.toISOString();
  const booking: PhoneBooking = {
    id: clock.id(),
    office: state.office,
    name: input.name,
    phone: input.phone,
    email: input.email,
    source: input.source,
    sourceRef: input.sourceRef,
    slotStart: input.slotStart,
    notes: input.notes,
    noteThread: Array.isArray(input.noteThread) ? input.noteThread : [],
    status: "booked",
    iecCandidateId: null,
    createdAt: now,
    updatedAt: now,
  };
  return {
    created: true,
    booking,
    state: stamp({ ...state, bookings: [...state.bookings, booking] }, clock),
  };
}

function findBooking(
  state: OfficeScheduleState,
  lookup: { bookingId?: string; phone?: string; slotStart?: string },
): PhoneBooking {
  if (lookup.bookingId) {
    const match = state.bookings.find((booking) => booking.id === lookup.bookingId);
    if (!match) throw new BoardError("That phone interview is not on this office's list.", 404);
    if (match.office !== state.office) throw new BoardError("That booking belongs to the other office.", 409);
    return match;
  }
  if (lookup.phone && lookup.slotStart) {
    const phone = normalizeUsPhone(lookup.phone);
    const slotStart = parseSlotStart(lookup.slotStart);
    const match = state.bookings.find(
      (booking) => booking.phone === phone && booking.slotStart === slotStart && booking.status !== "cancelled",
    );
    if (!match) throw new BoardError("That phone interview is not on this office's list.", 404);
    return match;
  }
  throw new BoardError("Send a booking id, or a phone and slot start.");
}

export function parseBookingLookup(body: unknown, office: OfficeId): {
  office: OfficeId;
  bookingId: string;
  phone: string;
  slotStart: string;
} {
  if (!body || typeof body !== "object") throw new BoardError("Missing booking details.");
  const raw = body as Record<string, unknown>;
  const parsedOffice = raw.office == null || raw.office === "" ? office : parseOfficeId(raw.office);
  if (parsedOffice !== office) throw new BoardError("That booking belongs to the other office.", 409);
  return {
    office: parsedOffice,
    bookingId: typeof raw.bookingId === "string" ? raw.bookingId.trim() : typeof raw.id === "string" ? raw.id.trim() : "",
    phone: typeof raw.phone === "string" ? raw.phone : "",
    slotStart: typeof raw.slotStart === "string" ? raw.slotStart : "",
  };
}

export function cancelBooking(
  state: OfficeScheduleState,
  lookup: { bookingId?: string; phone?: string; slotStart?: string },
  clock: Clock,
): { state: OfficeScheduleState; booking: PhoneBooking } {
  const current = findBooking(state, lookup);
  if (current.status === "cancelled") return { state, booking: current };
  const booking: PhoneBooking = {
    ...current,
    status: "cancelled",
    updatedAt: clock.now.toISOString(),
  };
  return {
    booking,
    state: stamp(
      { ...state, bookings: state.bookings.map((item) => (item.id === booking.id ? booking : item)) },
      clock,
    ),
  };
}

export function rescheduleBooking(
  state: OfficeScheduleState,
  lookup: { bookingId?: string; phone?: string; slotStart?: string },
  nextSlotStart: string,
  clock: Clock,
): { state: OfficeScheduleState; booking: PhoneBooking } {
  const current = findBooking(state, lookup);
  if (!isActiveBooking(current)) throw new BoardError("Only a booked phone interview can be moved.", 409);
  const slotStart = parseSlotStart(nextSlotStart);
  if (slotStart === current.slotStart) return { state, booking: current };

  const duplicate = state.bookings.find(
    (booking) =>
      booking.id !== current.id &&
      booking.phone === current.phone &&
      booking.slotStart === slotStart &&
      isActiveBooking(booking),
  );
  if (duplicate) return { state, booking: duplicate };

  assertSlotOpen(state, slotStart, clock.now, current.id);
  const booking: PhoneBooking = {
    ...current,
    slotStart,
    updatedAt: clock.now.toISOString(),
  };
  return {
    booking,
    state: stamp(
      { ...state, bookings: state.bookings.map((item) => (item.id === booking.id ? booking : item)) },
      clock,
    ),
  };
}

export function setBookingStatus(
  state: OfficeScheduleState,
  id: string,
  status: BookingStatus,
  clock: Clock,
  extras: { iecCandidateId?: string | null } = {},
): { state: OfficeScheduleState; booking: PhoneBooking } {
  if (!BOOKING_STATUSES.includes(status)) throw new BoardError("Choose a valid interview status.");
  const current = state.bookings.find((booking) => booking.id === id);
  if (!current) throw new BoardError("That phone interview is not on this office's list.", 404);
  const booking: PhoneBooking = {
    ...current,
    status,
    iecCandidateId: extras.iecCandidateId === undefined ? current.iecCandidateId : extras.iecCandidateId,
    updatedAt: clock.now.toISOString(),
  };
  return {
    booking,
    state: stamp(
      { ...state, bookings: state.bookings.map((item) => (item.id === id ? booking : item)) },
      clock,
    ),
  };
}

export function updateScheduleConfig(
  state: OfficeScheduleState,
  config: OfficeScheduleConfig,
  clock: Clock,
): OfficeScheduleState {
  return stamp({ ...state, config }, clock);
}

export function normalizeScheduleState(raw: unknown, office: OfficeId): OfficeScheduleState {
  if (!raw || typeof raw !== "object") return createInitialScheduleState(office);
  const value = raw as Partial<OfficeScheduleState>;
  const bookings = Array.isArray(value.bookings) ? value.bookings : [];
  return {
    schemaVersion: 1,
    office,
    config: normalizeScheduleConfig(value.config),
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    bookings: bookings.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Partial<PhoneBooking>;
      if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.phone !== "string") return [];
      if (row.office && row.office !== office) return [];
      return [
        {
          id: row.id,
          office,
          name: row.name,
          phone: row.phone,
          email: typeof row.email === "string" ? row.email : "",
          source: SCHEDULE_SOURCES.includes(row.source as ScheduleSource) ? (row.source as ScheduleSource) : "pipeline",
          sourceRef: typeof row.sourceRef === "string" ? row.sourceRef : "",
          slotStart: typeof row.slotStart === "string" ? row.slotStart : new Date().toISOString(),
          notes: typeof row.notes === "string" ? row.notes : "",
          noteThread: Array.isArray(row.noteThread) ? row.noteThread : [],
          status: BOOKING_STATUSES.includes(row.status as BookingStatus) ? (row.status as BookingStatus) : "booked",
          iecCandidateId: typeof row.iecCandidateId === "string" ? row.iecCandidateId : null,
          createdAt: typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString(),
          updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : new Date().toISOString(),
        } satisfies PhoneBooking,
      ];
    }),
  };
}

export function sourceLabel(source: ScheduleSource): string {
  return SOURCE_LABELS[source];
}

export function splitPersonName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  return { firstName: parts[0] ?? "Candidate", lastName: parts.slice(1).join(" ") };
}

export function phoenixDayOfSlot(slotStart: string): string {
  return formatPhoenixISODate(new Date(slotStart));
}

export function weekdayLabel(isoDate: string): string {
  return phoenixWeekday(phoenixWallTimeToUtc(isoDate, "12:00"));
}
