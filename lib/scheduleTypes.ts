import type { OfficeId } from "./types";

export type ScheduleSource = "ziprecruiter" | "online_app" | "pipeline";

export type BookingStatus =
  | "booked"
  | "completed"
  | "no_answer"
  | "moved_to_in_person"
  | "not_a_fit"
  | "cancelled";

export type OfficeScheduleConfig = {
  /** 0 = Sunday … 6 = Saturday, Phoenix calendar. */
  availableDays: number[];
  startTime: string;
  endTime: string;
  slotMinutes: number;
  maxBookingsPerSlot: number;
  blackoutDates: string[];
};

export type PhoneBooking = {
  id: string;
  office: OfficeId;
  name: string;
  phone: string;
  email: string;
  source: ScheduleSource;
  sourceRef: string;
  slotStart: string;
  notes: string;
  status: BookingStatus;
  iecCandidateId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OfficeScheduleState = {
  schemaVersion: number;
  office: OfficeId;
  config: OfficeScheduleConfig;
  bookings: PhoneBooking[];
  updatedAt: string;
};

export type OpenSlot = {
  slotStart: string;
  label: string;
  remaining: number;
};

export type SubmittedBeforeFlag = {
  inPipeline: boolean;
  inInterviews: boolean;
  message: string;
};

export type PhoneBookingView = PhoneBooking & {
  phoneLabel: string;
  slotLabel: string;
  sourceLabel: string;
  submittedBefore: SubmittedBeforeFlag | null;
};

export const BOOKING_STATUSES: BookingStatus[] = [
  "booked",
  "completed",
  "no_answer",
  "moved_to_in_person",
  "not_a_fit",
  "cancelled",
];

export const SCHEDULE_SOURCES: ScheduleSource[] = ["ziprecruiter", "online_app", "pipeline"];

export const SOURCE_LABELS: Record<ScheduleSource, string> = {
  ziprecruiter: "ZipRecruiter",
  online_app: "Online app",
  pipeline: "Pipeline",
};

export const STATUS_LABELS: Record<BookingStatus, string> = {
  booked: "Booked",
  completed: "Completed",
  no_answer: "No answer",
  moved_to_in_person: "Moved to in-person",
  not_a_fit: "Not a fit",
  cancelled: "Cancelled",
};

export const DEFAULT_SCHEDULE_CONFIG: OfficeScheduleConfig = {
  availableDays: [1, 2, 3, 4, 5],
  startTime: "09:00",
  endTime: "16:00",
  slotMinutes: 15,
  maxBookingsPerSlot: 1,
  blackoutDates: [],
};

export const ACTIVE_BOOKING_STATUSES: BookingStatus[] = ["booked"];
