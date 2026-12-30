import assert from "node:assert/strict";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import test from "node:test";

import { assertPasscode } from "./auth";
import { createFileRepository } from "./store";
import { formatPhoenixISODate } from "./time";
import { readPendingWrite, signPendingWrite } from "./assistant/confirm";
import { runAssistantTurn } from "./assistant/chat";
import type { LlmClient } from "./assistant/provider";
import { assistantTools, executeConfirmedWrite, proposeWrite, runReadTool, type AssistantRuntime } from "./assistant/tools";
import type { IecAdapter, StreamEvent } from "./assistant/types";

const NOW = new Date("2026-12-30T18:00:00.000Z");

async function withRuntime(run: (runtime: AssistantRuntime, dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "express-assistant-"));
  const repo = createFileRepository(path.join(dir, "board.json"));
  const runtime: AssistantRuntime = { repo, iec: null, now: NOW };
  try {
    await run(runtime, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("read tools return open orders, leaderboard, wins, and lost rows from the board", async () => {
  await withRuntime(async (runtime) => {
    const created = await runtime.repo.createOrder({
      office: "mesa",
      client: "State Seal",
      position: "Machine Operator",
      payRate: "$20/hr",
      shift: "1st Shift",
      openings: 3,
      filled: 0,
      recruiterId: "rec_alex",
      dateOpened: formatPhoenixISODate(NOW),
      notes: "",
    });
    const orderId = created.state.orders[0].id;
    await runtime.repo.fill(orderId, "increment", "rec_alex");
    await runtime.repo.createOrder({
      office: "tempe",
      client: "ACME",
      position: "Forklift Operator",
      payRate: "$19/hr",
      shift: "1st Shift",
      openings: 1,
      filled: 1,
      recruiterId: "rec_ivonne",
      dateOpened: formatPhoenixISODate(NOW),
      notes: "",
    });
    const lost = await runtime.repo.createOrder({
      office: "mesa",
      client: "Pulled Co",
      position: "Picker",
      payRate: "$17/hr",
      shift: "2nd Shift",
      openings: 2,
      filled: 0,
      recruiterId: "rec_tim",
      dateOpened: formatPhoenixISODate(NOW),
      notes: "",
    });
    await runtime.repo.competitor(lost.state.orders.find((order) => order.client === "Pulled Co")!.id, "mark");

    const open = (await runReadTool(runtime, "list_open_orders", JSON.stringify({ office: "mesa" }))) as {
      count: number;
      orders: Array<{ client: string; filled: number; openings: number }>;
    };
    assert.equal(open.count, 1);
    assert.equal(open.orders[0]?.client, "State Seal");
    assert.equal(open.orders[0]?.filled, 1);
    assert.equal(open.orders[0]?.openings, 3);

    const board = (await runReadTool(runtime, "get_leaderboard", "{}")) as {
      recruiters: Array<{ name: string; heads: number }>;
    };
    assert.equal(board.recruiters[0]?.name, "Alex");
    assert.equal(board.recruiters[0]?.heads, 1);

    const wins = (await runReadTool(runtime, "get_wins", JSON.stringify({ office: "tempe" }))) as {
      wins: Array<{ client: string }>;
    };
    assert.equal(wins.wins[0]?.client, "ACME");

    const lostReport = (await runReadTool(runtime, "get_lost_report", JSON.stringify({ office: "mesa" }))) as {
      count: number;
      orders: Array<{ client: string }>;
    };
    assert.equal(lostReport.count, 1);
    assert.equal(lostReport.orders[0]?.client, "Pulled Co");
  });
});

test("IEC tools stay unregistered until the adapter is present", () => {
  const withoutIec = assistantTools(false).map((tool) => tool.function.name);
  assert.equal(withoutIec.includes("list_iec_candidates"), false);
  assert.equal(withoutIec.includes("propose_add_iec_candidate"), false);
  const withIec = assistantTools(true).map((tool) => tool.function.name);
  assert.equal(withIec.includes("list_iec_candidates"), true);
  assert.equal(withIec.includes("propose_set_iec_outcome"), true);
});

test("a write is only a proposal until confirmation, and confirm still needs the passcode", async () => {
  process.env.TEAM_PASSCODE = "desk-code";
  await withRuntime(async (runtime) => {
    const pending = await proposeWrite(
      runtime,
      "propose_add_order",
      JSON.stringify({
        office: "mesa",
        client: "Demo Client",
        position: "Warehouse Associate",
        payRate: "$18.00/hr",
        shift: "1st Shift",
        openings: 2,
        recruiter: "Alex",
      }),
    );
    const before = await runtime.repo.read();
    assert.equal(before.orders.length, 0);
    assert.match(pending.summary, /Warehouse Associate/);
    assert.equal(pending.tool, "propose_add_order");

    const token = signPendingWrite(pending);
    const restored = readPendingWrite(token);
    assert.equal(restored.summary, pending.summary);

    assert.throws(() => assertPasscode(null), /passcode didn't match/);
    assert.throws(() => assertPasscode("wrong"), /passcode didn't match/);

    const stillEmpty = await runtime.repo.read();
    assert.equal(stillEmpty.orders.length, 0);

    assertPasscode("desk-code");
    await executeConfirmedWrite(runtime, restored);
    const after = await runtime.repo.read();
    assert.equal(after.orders.length, 1);
    assert.equal(after.orders[0]?.client, "Demo Client");
    assert.equal(after.orders[0]?.office, "mesa");
  });
});

test("fill and competitor writes do not run until the confirmed execute step", async () => {
  await withRuntime(async (runtime) => {
    const created = await runtime.repo.createOrder({
      office: "tempe",
      client: "ACME",
      position: "Forklift Operator",
      payRate: "$19/hr",
      shift: "1st Shift",
      openings: 2,
      filled: 0,
      recruiterId: "rec_ivonne",
      dateOpened: formatPhoenixISODate(NOW),
      notes: "",
    });
    const orderId = created.state.orders[0].id;
    const fill = await proposeWrite(
      runtime,
      "propose_record_fill",
      JSON.stringify({ orderId, recruiter: "Jane" }),
    );
    assert.equal((await runtime.repo.read()).orders[0]?.filled, 0);
    await executeConfirmedWrite(runtime, fill);
    const filled = await runtime.repo.read();
    assert.equal(filled.orders[0]?.filled, 1);
    assert.equal(filled.fillEvents[0]?.recruiterId, "rec_jane");
    assert.ok(filled.celebrations.length > 0);

    const competitor = await proposeWrite(
      runtime,
      "propose_mark_competitor_filled",
      JSON.stringify({ orderId }),
    );
    assert.equal((await runtime.repo.read()).orders[0]?.competitorFilledAt, null);
    await executeConfirmedWrite(runtime, competitor);
    assert.ok((await runtime.repo.read()).orders[0]?.competitorFilledAt);
  });
});

test("IEC writes use the adapter only after confirmation", async () => {
  const candidates: Array<{ id: string; firstName: string; lastName: string; confirmationStatus: string }> = [];
  const iec: IecAdapter = {
    async listCandidates() {
      return candidates.map((item) => ({
        id: item.id,
        firstName: item.firstName,
        lastName: item.lastName,
        phone: "+14805550101",
        email: "",
        office: "mesa",
        positionType: "gen_csr",
        position: "Call Center Representative",
        payRate: "$18/hr",
        recruiterId: "rec_alex",
        expressInterviewDate: null,
        expressInterviewTime: null,
        iecInterviewDate: "2026-12-31",
        iecInterviewTime: "10:00",
        confirmationStatus: item.confirmationStatus,
        outcome: "pending",
        stage: item.confirmationStatus === "confirmed" ? "confirmed" : "iec_scheduled",
        hireDetails: null,
        notes: "",
      }));
    },
    upcomingInterviewDays() {
      return ["2026-12-31"];
    },
    async getInfo() {
      return { dressCode: "Business casual" };
    },
    async createCandidate(body) {
      const raw = body as { firstName: string; lastName: string };
      const candidate = {
        id: "iec-1",
        firstName: raw.firstName,
        lastName: raw.lastName,
        confirmationStatus: "pending",
      };
      candidates.push(candidate);
      return (await this.listCandidates())[0];
    },
    async updateCandidate(id, body) {
      const raw = body as { confirmationStatus?: string };
      const current = candidates.find((item) => item.id === id);
      if (!current) throw new Error("missing");
      if (raw.confirmationStatus) current.confirmationStatus = raw.confirmationStatus;
      return (await this.listCandidates())[0];
    },
  };

  await withRuntime(async (runtime) => {
    runtime.iec = iec;
    const pending = await proposeWrite(
      runtime,
      "propose_add_iec_candidate",
      JSON.stringify({
        firstName: "Riley",
        lastName: "Chen",
        phone: "4805550101",
        office: "mesa",
        positionType: "admissions",
        recruiter: "Alex",
        iecInterviewDate: "2026-12-31",
        iecInterviewTime: "10:00",
      }),
    );
    assert.equal(candidates.length, 0);
    await executeConfirmedWrite(runtime, pending);
    assert.equal(candidates.length, 1);

    const confirm = await proposeWrite(
      runtime,
      "propose_update_iec_confirmation",
      JSON.stringify({ name: "Riley Chen", confirmationStatus: "confirmed" }),
    );
    assert.equal(candidates[0]?.confirmationStatus, "pending");
    await executeConfirmedWrite(runtime, confirm);
    assert.equal(candidates[0]?.confirmationStatus, "confirmed");
  });
});

test("merged IEC libs can list by stage, office, and date, and writes stay unsent", async () => {
  const { createIecFileRepository, resetIecRepositoryForTests } = await import("./iecStore");
  const { loadIecAdapter } = await import("./assistant/iec");
  const dir = await mkdtemp(path.join(tmpdir(), "express-assistant-iec-"));
  process.env.IEC_FILE = path.join(dir, "iec.json");
  process.env.IEC_INFO_FILE = path.join(dir, "iec-info.json");
  resetIecRepositoryForTests();
  try {
    await withRuntime(async (runtime) => {
      const iec = await loadIecAdapter();
      assert.ok(iec);
      runtime.iec = iec;
      const pending = await proposeWrite(
        runtime,
        "propose_add_iec_candidate",
        JSON.stringify({
          firstName: "Riley",
          lastName: "Chen",
          phone: "4805550101",
          office: "mesa",
          positionType: "admissions",
          recruiter: "Alex",
          iecInterviewDate: "2026-12-31",
          iecInterviewTime: "10:00",
        }),
      );
      const listedBefore = (await runReadTool(
        runtime,
        "list_iec_candidates",
        JSON.stringify({ office: "mesa", iecDate: "2026-12-31" }),
      )) as { count: number };
      assert.equal(listedBefore.count, 0);
      await executeConfirmedWrite(runtime, pending);

      const byDate = (await runReadTool(
        runtime,
        "list_iec_candidates",
        JSON.stringify({ office: "mesa", iecDate: "2026-12-31", stage: "iec_scheduled" }),
      )) as { count: number; candidates: Array<{ name: string; confirmationStatus: string }> };
      assert.equal(byDate.count, 1);
      assert.equal(byDate.candidates[0]?.name, "Riley Chen");

      const upcoming = (await runReadTool(runtime, "get_upcoming_iec_interviews", JSON.stringify({ office: "mesa" }))) as {
        interviews: Array<{ date: string; pending: Array<{ name: string }> }>;
      };
      assert.equal(upcoming.interviews.some((day) => day.date === "2026-12-31" && day.pending[0]?.name === "Riley Chen"), true);

      const info = (await runReadTool(runtime, "get_iec_info", "{}")) as { dressCode?: string };
      assert.match(String(info.dressCode ?? ""), /casual/i);

      const confirm = await proposeWrite(
        runtime,
        "propose_update_iec_confirmation",
        JSON.stringify({ name: "Riley Chen", confirmationStatus: "confirmed" }),
      );
      await executeConfirmedWrite(runtime, confirm);
      const confirmed = (await runReadTool(
        runtime,
        "list_iec_candidates",
        JSON.stringify({ confirmationStatus: "confirmed", stage: "confirmed" }),
      )) as { count: number };
      assert.equal(confirmed.count, 1);

      const outcome = await proposeWrite(
        runtime,
        "propose_set_iec_outcome",
        JSON.stringify({
          name: "Riley Chen",
          outcome: "hired",
          hireDetails: { startDate: "2027-01-05", startTime: "08:00", payRate: "$18/hr" },
        }),
      );
      await executeConfirmedWrite(runtime, outcome);

      const repo = createIecFileRepository(process.env.IEC_FILE as string);
      const saved = (await repo.read()).candidates[0];
      assert.equal(saved?.outcome, "hired");
      assert.equal(saved?.hireDetails?.startDate, "2027-01-05");
      assert.equal(saved?.messages.iecConfirmation.status, "not_sent");
      assert.equal(saved?.messages.hireConfirmation.status, "not_sent");
    });
  } finally {
    resetIecRepositoryForTests();
    delete process.env.IEC_FILE;
    delete process.env.IEC_INFO_FILE;
    await rm(dir, { recursive: true, force: true });
  }
});

test("a mocked model can answer from tools and a write still waits for the card", async () => {
  process.env.TEAM_PASSCODE = "desk-code";
  await withRuntime(async (runtime) => {
    await runtime.repo.createOrder({
      office: "mesa",
      client: "State Seal",
      position: "Machine Operator",
      payRate: "$20/hr",
      shift: "1st Shift",
      openings: 2,
      filled: 0,
      recruiterId: "rec_alex",
      dateOpened: formatPhoenixISODate(NOW),
      notes: "",
    });

    const events: StreamEvent[] = [];
    const reader: LlmClient = {
      async complete({ messages, onDelta }) {
        const sawTool = messages.some((message) => message.role === "tool");
        if (!sawTool) {
          return {
            content: "",
            toolCalls: [{ id: "t1", name: "list_open_orders", arguments: "{\"office\":\"mesa\"}" }],
          };
        }
        const text = "Mesa has 1 open order: Machine Operator at State Seal, 0 of 2 filled.";
        onDelta?.(text);
        return { content: text, toolCalls: [] };
      },
    };
    await runAssistantTurn({
      messages: [{ role: "user", content: "What orders are open in Mesa?" }],
      runtime,
      client: reader,
      emit: (event) => events.push(event),
    });
    const answer = events.filter((event) => event.type === "delta").map((event) => event.text).join("");
    assert.match(answer, /State Seal/);
    assert.equal((await runtime.repo.read()).orders[0]?.filled, 0);

    const writeEvents: StreamEvent[] = [];
    const writer: LlmClient = {
      async complete({ messages, onDelta }) {
        const sawTool = messages.some((message) => message.role === "tool");
        if (!sawTool) {
          return {
            content: "",
            toolCalls: [
              {
                id: "w1",
                name: "propose_record_fill",
                arguments: JSON.stringify({
                  matchClient: "State Seal",
                  matchPosition: "Machine Operator",
                  recruiter: "Alex",
                }),
              },
            ],
          };
        }
        const text = "Review the confirmation card. Nothing is saved until you tap Confirm.";
        onDelta?.(text);
        return { content: text, toolCalls: [] };
      },
    };
    await runAssistantTurn({
      messages: [{ role: "user", content: "Record a fill for Alex on the State Seal operator order." }],
      runtime,
      client: writer,
      emit: (event) => writeEvents.push(event),
    });
    assert.equal(writeEvents.some((event) => event.type === "confirmation"), true);
    assert.equal((await runtime.repo.read()).orders[0]?.filled, 0);
  });
});
