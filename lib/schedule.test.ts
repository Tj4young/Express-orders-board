import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

process.env.TEAM_PASSCODE = "tempe-mesa";
process.env.SCHEDULER_TOKEN = "scheduler-secret-token";
process.env.BOARD_FILE = path.join(mkdtempSync(path.join(tmpdir(), "sched-board-")), "board.json");
process.env.IEC_FILE = path.join(mkdtempSync(path.join(tmpdir(), "sched-iec-")), "iec.json");
process.env.IEC_PIPELINE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "sched-pipeline-")), "pipeline.json");
process.env.IEC_STOP_FILE = path.join(mkdtempSync(path.join(tmpdir(), "sched-stop-")), "stop.json");
process.env.SCHEDULE_FILE_TEMPE = path.join(mkdtempSync(path.join(tmpdir(), "sched-tempe-")), "interviews.json");
process.env.SCHEDULE_FILE_MESA = path.join(mkdtempSync(path.join(tmpdir(), "sched-mesa-")), "interviews.json");
process.env.ZIP_FILE_TEMPE = path.join(mkdtempSync(path.join(tmpdir(), "sched-zip-tempe-")), "zip.json");
process.env.ZIP_FILE_MESA = path.join(mkdtempSync(path.join(tmpdir(), "sched-zip-mesa-")), "zip.json");
process.env.INQUIRY_FILE_TEMPE = path.join(mkdtempSync(path.join(tmpdir(), "sched-inq-tempe-")), "inquiries.json");
process.env.INQUIRY_FILE_MESA = path.join(mkdtempSync(path.join(tmpdir(), "sched-inq-mesa-")), "inquiries.json");

import { GET as GET_SLOTS } from "../app/api/schedule/slots/route";
import { POST as BOOK } from "../app/api/schedule/book/route";
import { POST as CANCEL } from "../app/api/schedule/cancel/route";
import { POST as RESCHEDULE } from "../app/api/schedule/reschedule/route";
import { GET as LIST } from "../app/api/schedule/route";
import { POST as STAFF_ACTION } from "../app/api/schedule/bookings/[id]/route";
import { GET as LIST_INQUIRIES, POST as ADD_INQUIRY } from "../app/api/scheduler/inquiries/route";
import { POST as INQUIRY_ACTION } from "../app/api/schedule/inquiries/[id]/route";
import { resetInquiryStoresForTests } from "./inquiryStore";
import { resetZipStoresForTests } from "./zipStore";
import { resetIecRepositoryForTests, getIecRepository } from "./iecStore";
import { getPipelineRepository, resetPipelineStoresForTests } from "./iecPipelineStore";
import {
  bookSlot,
  createInitialScheduleState,
  formatSlotLabel,
  generateOpenSlots,
  phoenixWallTimeToUtc,
  slotStartsOnDay,
} from "./schedule";
import { resetScheduleStoresForTests, getScheduleRepository } from "./scheduleStore";
import { resetRepositoryForTests } from "./store";
import { setWhippyClientForTests } from "./whippy";

const token = { authorization: "Bearer scheduler-secret-token", "content-type": "application/json" };
const passcode = { "x-team-passcode": "tempe-mesa", "content-type": "application/json" };

function resetAll() {
  resetRepositoryForTests();
  resetIecRepositoryForTests();
  resetPipelineStoresForTests();
  resetScheduleStoresForTests();
  resetInquiryStoresForTests();
  resetZipStoresForTests();
  rmSync(process.env.IEC_FILE as string, { force: true });
  rmSync(process.env.IEC_PIPELINE_FILE as string, { force: true });
  rmSync(process.env.SCHEDULE_FILE_TEMPE as string, { force: true });
  rmSync(process.env.SCHEDULE_FILE_MESA as string, { force: true });
  rmSync(process.env.ZIP_FILE_TEMPE as string, { force: true });
  rmSync(process.env.ZIP_FILE_MESA as string, { force: true });
  rmSync(process.env.INQUIRY_FILE_TEMPE as string, { force: true });
  rmSync(process.env.INQUIRY_FILE_MESA as string, { force: true });
}

async function nextOpenSlot(office: "tempe" | "mesa" = "mesa"): Promise<string> {
  const response = await GET_SLOTS(
    new Request(`http://local/api/schedule/slots?office=${office}&days=10`, { headers: token }),
  );
  const body = (await response.json()) as { slots: Array<{ slotStart: string }> };
  const slot = body.slots[0]?.slotStart;
  if (!slot) throw new Error("No open slot in the next 10 days.");
  return slot;
}

test("Phoenix slot labels stay on Arizona time with no DST shift", () => {
  const slot = phoenixWallTimeToUtc("2026-12-31", "10:15").toISOString();
  assert.equal(slot, "2026-12-31T17:15:00.000Z");
  assert.equal(formatSlotLabel(slot), "Thu 12/31 10:15 AM");
  const summer = phoenixWallTimeToUtc("2026-07-15", "09:00").toISOString();
  assert.equal(summer, "2026-07-15T16:00:00.000Z");
  assert.equal(formatSlotLabel(summer), "Wed 7/15 9:00 AM");
});

test("default slots are weekday 15-minute Phoenix times from 9:00 to 16:00", () => {
  const state = createInitialScheduleState("tempe");
  const thursday = slotStartsOnDay("2026-12-31", state.config);
  assert.equal(thursday[0], phoenixWallTimeToUtc("2026-12-31", "09:00").toISOString());
  assert.equal(thursday.at(-1), phoenixWallTimeToUtc("2026-12-31", "15:45").toISOString());
  assert.equal(thursday.length, 28);
  assert.deepEqual(slotStartsOnDay("2027-01-02", state.config), []);
  const open = generateOpenSlots(state, { now: new Date("2026-12-31T16:00:00.000Z"), days: 1 });
  assert.equal(open[0]?.label, "Thu 12/31 9:00 AM");
  assert.equal(open.some((slot) => slot.slotStart === phoenixWallTimeToUtc("2026-12-31", "09:00").toISOString()), true);
});

test("blackout dates and past slots stay closed", () => {
  const state = createInitialScheduleState("mesa");
  state.config.blackoutDates = ["2026-12-31"];
  assert.deepEqual(slotStartsOnDay("2026-12-31", state.config), []);
  const afternoon = generateOpenSlots(createInitialScheduleState("mesa"), {
    now: new Date("2026-12-31T18:00:00.000Z"),
    days: 1,
  });
  assert.equal(afternoon.some((slot) => slot.label.includes("10:15 AM")), false);
  assert.equal(afternoon[0]?.label, "Thu 12/31 11:00 AM");
});

test("booking the same slot twice is rejected, and phone plus slot dedupes", () => {
  const clock = { now: new Date("2026-12-30T16:00:00.000Z"), id: () => "book-1" };
  const slotStart = phoenixWallTimeToUtc("2026-12-31", "10:15").toISOString();
  const first = bookSlot(
    createInitialScheduleState("mesa"),
    {
      office: "mesa",
      name: "Riley Example",
      phone: "+14805550144",
      email: "",
      source: "ziprecruiter",
      sourceRef: "zip-example-1",
      slotStart,
      notes: "EXAMPLE booking",
    },
    clock,
  );
  assert.equal(first.created, true);
  const again = bookSlot(
    first.state,
    {
      office: "mesa",
      name: "Riley Example",
      phone: "+14805550144",
      email: "",
      source: "ziprecruiter",
      sourceRef: "zip-example-1",
      slotStart,
      notes: "",
    },
    { now: clock.now, id: () => "book-2" },
  );
  assert.equal(again.created, false);
  assert.equal(again.booking.id, "book-1");
  assert.throws(
    () =>
      bookSlot(
        first.state,
        {
          office: "mesa",
          name: "Morgan Example",
          phone: "+14805550199",
          email: "",
          source: "pipeline",
          sourceRef: "",
          slotStart,
          notes: "",
        },
        { now: clock.now, id: () => "book-3" },
      ),
    /already booked/,
  );
});

test("Tempe and Mesa never share slots or bookings", async () => {
  resetAll();
  const slotStart = await nextOpenSlot("mesa");
  const mesa = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        name: "Avery Example",
        phone: "4805550188",
        source: "ziprecruiter",
        slotStart,
      }),
    }),
  );
  assert.equal(mesa.status, 201);
  const tempeSlots = await GET_SLOTS(
    new Request(`http://local/api/schedule/slots?office=tempe&days=10`, { headers: token }),
  );
  const tempeBody = (await tempeSlots.json()) as { slots: Array<{ slotStart: string }> };
  assert.equal(tempeBody.slots.some((slot) => slot.slotStart === slotStart), true);

  const tempeBook = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "tempe",
        name: "Riley Example",
        phone: "4805550144",
        source: "online_app",
        slotStart,
      }),
    }),
  );
  assert.equal(tempeBook.status, 201);

  const mesaList = await LIST(new Request("http://local/api/schedule?office=mesa&range=week", { headers: passcode }));
  const tempeList = await LIST(new Request("http://local/api/schedule?office=tempe&range=week", { headers: passcode }));
  const mesaBody = (await mesaList.json()) as { bookings: Array<{ name: string; office: string }> };
  const tempeBodyList = (await tempeList.json()) as { bookings: Array<{ name: string; office: string }> };
  assert.equal(mesaBody.bookings.every((row) => row.office === "mesa"), true);
  assert.equal(tempeBodyList.bookings.every((row) => row.office === "tempe"), true);
  assert.equal(mesaBody.bookings.some((row) => row.name === "Avery Example"), true);
  assert.equal(mesaBody.bookings.some((row) => row.name === "Riley Example"), false);
  assert.equal(tempeBodyList.bookings.some((row) => row.name === "Riley Example"), true);
});

test("scheduler token is required to book, and booking never sends a text", async () => {
  resetAll();
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-sched" };
    },
  });
  const denied = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer wrong-token" },
      body: JSON.stringify({
        office: "mesa",
        name: "Riley Example",
        phone: "4805550144",
        source: "ziprecruiter",
        slotStart: await nextOpenSlot(),
      }),
    }),
  );
  assert.equal(denied.status, 401);
  const missing = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({ office: "mesa", source: "ziprecruiter", slotStart: await nextOpenSlot() }),
    }),
  );
  assert.equal(missing.status, 400);
  const slotStart = await nextOpenSlot();
  const booked = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        name: "Riley Example",
        phone: "4805550144",
        source: "ziprecruiter",
        slotStart,
      }),
    }),
  );
  assert.equal(booked.status, 201);
  const dup = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        name: "Riley Example",
        phone: "4805550144",
        source: "ziprecruiter",
        slotStart,
      }),
    }),
  );
  assert.equal(dup.status, 200);
  const conflict = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        name: "Morgan Example",
        phone: "4805550177",
        source: "pipeline",
        slotStart,
      }),
    }),
  );
  assert.equal(conflict.status, 409);
  assert.equal(sends, 0);
  setWhippyClientForTests(null);
});

test("cancel frees the slot and reschedule moves the booking", async () => {
  resetAll();
  const first = await nextOpenSlot("tempe");
  const booked = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "tempe",
        name: "Riley Example",
        phone: "4805550144",
        source: "online_app",
        slotStart: first,
      }),
    }),
  );
  const bookedBody = (await booked.json()) as { booking: { id: string } };
  const slots = generateOpenSlots(await getScheduleRepository("tempe").read(), {
    now: new Date(),
    days: 10,
  });
  const next = slots.find((slot) => slot.slotStart !== first)?.slotStart;
  assert.ok(next);
  const moved = await RESCHEDULE(
    new Request("http://local/api/schedule/reschedule", {
      method: "POST",
      headers: token,
      body: JSON.stringify({ office: "tempe", bookingId: bookedBody.booking.id, nextSlotStart: next }),
    }),
  );
  assert.equal(moved.status, 200);
  const movedBody = (await moved.json()) as { booking: { slotStart: string } };
  assert.equal(movedBody.booking.slotStart, next);
  const cancelled = await CANCEL(
    new Request("http://local/api/schedule/cancel", {
      method: "POST",
      headers: token,
      body: JSON.stringify({ office: "tempe", bookingId: bookedBody.booking.id }),
    }),
  );
  assert.equal(cancelled.status, 200);
  const reopen = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "tempe",
        name: "Morgan Example",
        phone: "4805550177",
        source: "pipeline",
        slotStart: next,
      }),
    }),
  );
  assert.equal(reopen.status, 201);
});

test("submitted-before flag shows when the phone is already in the Mesa pipeline", async () => {
  resetAll();
  await getPipelineRepository().upsert({
    firstName: "Avery",
    lastName: "Example",
    phone: "4805550188",
    office: "mesa",
    source: "staff",
  });
  const slotStart = await nextOpenSlot();
  await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        name: "Avery Example",
        phone: "4805550188",
        source: "pipeline",
        slotStart,
      }),
    }),
  );
  const list = await LIST(new Request("http://local/api/schedule?office=mesa&range=week", { headers: passcode }));
  const body = (await list.json()) as { bookings: Array<{ submittedBefore: { message: string } | null }> };
  assert.match(body.bookings[0]?.submittedBefore?.message ?? "", /Submitted before/);
});

test("Mesa move to in-person writes IEC with doNotAutoText and never texts", async () => {
  resetAll();
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-handoff" };
    },
  });
  const slotStart = await nextOpenSlot();
  const booked = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        name: "Riley Example",
        phone: "4805550144",
        source: "ziprecruiter",
        slotStart,
      }),
    }),
  );
  const bookedBody = (await booked.json()) as { booking: { id: string } };
  const moved = await STAFF_ACTION(
    new Request(`http://local/api/schedule/bookings/${bookedBody.booking.id}`, {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({ office: "mesa", action: "move_to_in_person" }),
    }),
    { params: Promise.resolve({ id: bookedBody.booking.id }) },
  );
  assert.equal(moved.status, 200);
  const candidates = (await getIecRepository().read()).candidates;
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.doNotAutoText, true);
  assert.equal(candidates[0]?.office, "mesa");
  assert.equal(candidates[0]?.phone, "+14805550144");
  assert.equal(sends, 0);
  setWhippyClientForTests(null);
});

test("Zip applicant link is skipped when the store is missing and applied when it exists", async () => {
  resetAll();
  const slotStart = await nextOpenSlot();
  const booked = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "tempe",
        name: "Riley Example",
        phone: "4805550144",
        source: "ziprecruiter",
        sourceRef: "zip-example-1",
        slotStart,
      }),
    }),
  );
  assert.equal(booked.status, 201);

  writeFileSync(
    process.env.ZIP_FILE_TEMPE as string,
    JSON.stringify({
      schemaVersion: 1,
      office: "tempe",
      applicants: [
        {
          id: "zip-example-1",
          office: "tempe",
          name: "Riley Example",
          phone: "+14805550144",
          status: "new",
        },
      ],
      updatedAt: new Date().toISOString(),
    }),
  );
  const again = await BOOK(
    new Request("http://local/api/schedule/book", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "tempe",
        name: "Riley Example",
        phone: "4805550144",
        source: "ziprecruiter",
        sourceRef: "zip-example-1",
        slotStart,
      }),
    }),
  );
  assert.equal(again.status, 200);
  const { readZipApplicantsForTests } = await import("./scheduleLinks");
  const applicants = await readZipApplicantsForTests("tempe");
  assert.equal(applicants[0]?.status, "phone_interview_booked");
});

test("inquiry API requires the scheduler token, dedupes by phone, and never texts", async () => {
  resetAll();
  let sends = 0;
  setWhippyClientForTests({
    async listChannels() {
      return [{ id: "ch", name: "Mesa", phone: "+14805550000" }];
    },
    async sendSms() {
      sends += 1;
      return { id: "msg-inq" };
    },
  });
  const denied = await ADD_INQUIRY(
    new Request("http://local/api/scheduler/inquiries", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer wrong-token" },
      body: JSON.stringify({
        office: "mesa",
        firstName: "Riley",
        lastName: "Example",
        phone: "4805550144",
        source: "ziprecruiter",
        replyText: "YES",
      }),
    }),
  );
  assert.equal(denied.status, 401);

  const created = await ADD_INQUIRY(
    new Request("http://local/api/scheduler/inquiries", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        firstName: "Riley",
        lastName: "Example",
        phone: "4805550144",
        source: "ZipRecruiter",
        jobTitle: "EXAMPLE Warehouse",
        replyText: "YES",
        repliedAt: "2026-12-30T18:00:00.000Z",
      }),
    }),
  );
  assert.equal(created.status, 201);
  const again = await ADD_INQUIRY(
    new Request("http://local/api/scheduler/inquiries", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        firstName: "Riley",
        lastName: "Example",
        phone: "4805550144",
        source: "text_reply",
        replyText: "YES mornings only",
      }),
    }),
  );
  assert.equal(again.status, 200);
  const listed = await LIST_INQUIRIES(
    new Request("http://local/api/scheduler/inquiries?office=mesa", { headers: token }),
  );
  const body = (await listed.json()) as {
    count: number;
    inquiries: Array<{ phone: string; replies: unknown[]; replyText: string; office: string }>;
  };
  assert.equal(body.count, 1);
  assert.equal(body.inquiries[0]?.replies.length, 2);
  assert.equal(body.inquiries[0]?.replyText, "YES mornings only");
  assert.equal(sends, 0);
  setWhippyClientForTests(null);
});

test("inquiries stay on one office and notes carry onto the booking", async () => {
  resetAll();
  await ADD_INQUIRY(
    new Request("http://local/api/scheduler/inquiries", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        firstName: "Avery",
        lastName: "Example",
        phone: "4805550188",
        source: "matched_list",
        jobTitle: "EXAMPLE Forklift",
        orderId: "order-example-1",
        replyText: "YES",
      }),
    }),
  );
  await ADD_INQUIRY(
    new Request("http://local/api/scheduler/inquiries", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "tempe",
        firstName: "Casey",
        lastName: "Example",
        phone: "4805550166",
        source: "online_app",
        replyText: "Interested",
      }),
    }),
  );
  const mesaList = await LIST_INQUIRIES(
    new Request("http://local/api/scheduler/inquiries?office=mesa", { headers: passcode }),
  );
  const tempeList = await LIST_INQUIRIES(
    new Request("http://local/api/scheduler/inquiries?office=tempe", { headers: passcode }),
  );
  const mesaBody = (await mesaList.json()) as { inquiries: Array<{ id: string; firstName: string; office: string }> };
  const tempeBody = (await tempeList.json()) as { inquiries: Array<{ firstName: string; office: string }> };
  assert.equal(mesaBody.inquiries.every((row) => row.office === "mesa"), true);
  assert.equal(tempeBody.inquiries.every((row) => row.office === "tempe"), true);
  assert.equal(mesaBody.inquiries[0]?.firstName, "Avery");
  assert.equal(tempeBody.inquiries[0]?.firstName, "Casey");

  const inquiryId = mesaBody.inquiries[0]!.id;
  const noted = await INQUIRY_ACTION(
    new Request(`http://local/api/schedule/inquiries/${inquiryId}`, {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({ office: "mesa", action: "note", author: "Alex", text: "left voicemail" }),
    }),
    { params: Promise.resolve({ id: inquiryId }) },
  );
  assert.equal(noted.status, 200);

  const slotStart = await nextOpenSlot("mesa");
  const booked = await INQUIRY_ACTION(
    new Request(`http://local/api/schedule/inquiries/${inquiryId}`, {
      method: "POST",
      headers: passcode,
      body: JSON.stringify({ office: "mesa", action: "book", slotStart }),
    }),
    { params: Promise.resolve({ id: inquiryId }) },
  );
  assert.equal(booked.status, 200);
  const bookedBody = (await booked.json()) as {
    booking: { notes: string; noteThread: Array<{ author: string; text: string }> };
  };
  assert.match(bookedBody.booking.notes, /left voicemail/);
  assert.equal(bookedBody.booking.noteThread[0]?.author, "Alex");
  assert.equal(bookedBody.booking.noteThread[0]?.text, "left voicemail");

  const after = await LIST_INQUIRIES(
    new Request("http://local/api/scheduler/inquiries?office=mesa", { headers: passcode }),
  );
  const afterBody = (await after.json()) as { count: number };
  assert.equal(afterBody.count, 0);
});

test("inquiry submitted-before flag uses Mesa pipeline phones", async () => {
  resetAll();
  await getPipelineRepository().upsert({
    firstName: "Avery",
    lastName: "Example",
    phone: "4805550188",
    office: "mesa",
    source: "staff",
  });
  await ADD_INQUIRY(
    new Request("http://local/api/scheduler/inquiries", {
      method: "POST",
      headers: token,
      body: JSON.stringify({
        office: "mesa",
        firstName: "Avery",
        lastName: "Example",
        phone: "4805550188",
        source: "ziprecruiter",
        replyText: "YES",
      }),
    }),
  );
  const listed = await LIST_INQUIRIES(
    new Request("http://local/api/scheduler/inquiries?office=mesa", { headers: passcode }),
  );
  const body = (await listed.json()) as { inquiries: Array<{ submittedBefore: { message: string } | null }> };
  assert.match(body.inquiries[0]?.submittedBefore?.message ?? "", /Submitted before/);
});
