import "server-only";

import { BoardError } from "./board";
import { formatUsPhone } from "./iec";
import { getPipelineRepository } from "./iecPipelineStore";
import { inquiryName, inquiryRepliedLabel, notesSummary } from "./inquiries";
import { getInquiryRepository } from "./inquiryStore";
import { parseSlotStart } from "./schedule";
import { linkZipApplicantBooking, submittedBeforeForOffice } from "./scheduleLinks";
import { getScheduleRepository } from "./scheduleStore";
import {
  INQUIRY_SOURCE_LABELS,
  type InquirySource,
  type PhoneBooking,
  type SchedulerInquiry,
  type SchedulerInquiryView,
} from "./scheduleTypes";
import type { OfficeId } from "./types";

type PipelineStoreModule = {
  getPipelineRepository: typeof getPipelineRepository;
  getOfficePipelineRepository?: (office: OfficeId) => ReturnType<typeof getPipelineRepository>;
};

function bookingSource(source: InquirySource): PhoneBooking["source"] {
  if (source === "ziprecruiter" || source === "online_app" || source === "matched_list" || source === "text_reply") {
    return source;
  }
  return "pipeline";
}

export async function attachInquiryViews(office: OfficeId, inquiries: SchedulerInquiry[]): Promise<SchedulerInquiryView[]> {
  return Promise.all(
    inquiries.map(async (inquiry) => ({
      ...inquiry,
      name: inquiryName(inquiry),
      phoneLabel: formatUsPhone(inquiry.phone),
      sourceLabel: INQUIRY_SOURCE_LABELS[inquiry.source],
      repliedLabel: inquiryRepliedLabel(inquiry.repliedAt),
      submittedBefore: await submittedBeforeForOffice(office, inquiry.phone),
    })),
  );
}

async function pipelineForOffice(office: OfficeId) {
  const store = (await import("./iecPipelineStore")) as PipelineStoreModule;
  if (typeof store.getOfficePipelineRepository === "function") {
    return store.getOfficePipelineRepository(office);
  }
  if (office === "mesa") return store.getPipelineRepository();
  return null;
}

export async function bookInquiry(office: OfficeId, id: string, slotStart: string): Promise<{
  inquiry: SchedulerInquiry;
  booking: PhoneBooking;
}> {
  const inquiries = getInquiryRepository(office);
  const state = await inquiries.read();
  const inquiry = state.inquiries.find((item) => item.id === id);
  if (!inquiry) throw new BoardError("That inquiry is not on this office's list.", 404);
  if (inquiry.office !== office) throw new BoardError("That inquiry belongs to the other office.", 409);
  if (inquiry.status !== "open") throw new BoardError("That inquiry is no longer open.", 409);

  const booked = await getScheduleRepository(office).book({
    office,
    name: inquiryName(inquiry),
    phone: inquiry.phone,
    source: bookingSource(inquiry.source),
    sourceRef: inquiry.orderId || inquiry.id,
    slotStart: parseSlotStart(slotStart),
    notes: [inquiry.replyText, notesSummary(inquiry.notes)].filter(Boolean).join(" · "),
    noteThread: inquiry.notes,
  });
  await linkZipApplicantBooking(booked.booking);
  const updated = await inquiries.setStatus(id, "booked", { bookingId: booked.booking.id });
  return { inquiry: updated, booking: booked.booking };
}

export async function moveInquiryToPipeline(office: OfficeId, id: string): Promise<SchedulerInquiry> {
  const inquiries = getInquiryRepository(office);
  const state = await inquiries.read();
  const inquiry = state.inquiries.find((item) => item.id === id);
  if (!inquiry) throw new BoardError("That inquiry is not on this office's list.", 404);
  if (inquiry.office !== office) throw new BoardError("That inquiry belongs to the other office.", 409);

  const pipeline = await pipelineForOffice(office);
  if (pipeline) {
    await pipeline.upsert(
      {
        firstName: inquiry.firstName,
        lastName: inquiry.lastName,
        phone: inquiry.phone,
        office,
        positionInterest: inquiry.jobTitle,
        source: inquiry.source,
        notes: [inquiry.replyText, notesSummary(inquiry.notes)].filter(Boolean).join(" · "),
      },
      { source: inquiry.source },
    );
  }
  return inquiries.setStatus(id, "moved_to_pipeline");
}
