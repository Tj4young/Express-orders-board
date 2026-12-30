import { BoardError, isOfficeId, parseOrderInput } from "../board";
import { recruiterDisplayName } from "../credit";
import { matchesJobQuery } from "../filters";
import { lostClientTotals, lostOfficeTotals, lostOrderRows } from "../lost";
import { OFFICES } from "../offices";
import { activeOrders, scoreBoard, wins } from "../scoring";
import { isLostOrder, isOpenOrder, isSavedOrder } from "../status";
import { getRepository, type BoardRepository } from "../store";
import {
  currentPeriods,
  dayInPeriod,
  formatPhoenixISODate,
  formatPrettyDateTime,
  phoenixDayFromInstant,
} from "../time";
import type { BoardState, OfficeId, Order, Recruiter } from "../types";
import { parseCandidateInput } from "../iec";
import { loadIecAdapter } from "./iec";
import type { IecAdapter, IecCandidateView, PendingWrite, ToolDefinition } from "./types";

export const MAX_TOOL_LOOPS = 6;

export type AssistantRuntime = {
  repo: BoardRepository;
  iec: IecAdapter | null;
  now: Date;
};

const WRITE_TOOLS = new Set([
  "propose_add_order",
  "propose_update_order",
  "propose_record_fill",
  "propose_mark_competitor_filled",
  "propose_add_iec_candidate",
  "propose_update_iec_confirmation",
  "propose_set_iec_outcome",
  "propose_text_iec_pipeline",
  "propose_import_iec_pipeline",
]);

export function isWriteTool(name: string): boolean {
  return WRITE_TOOLS.has(name);
}

function officeParam() {
  return { type: "string", enum: ["tempe", "mesa", "all"], description: "Office filter. Use all for both offices." };
}

export function assistantTools(iecAvailable: boolean): ToolDefinition[] {
  const tools: ToolDefinition[] = [
    {
      type: "function",
      function: {
        name: "list_open_orders",
        description: "List or search open orders. Returns office, client, position, openings, filled, pay, shift, and recruiter.",
        parameters: {
          type: "object",
          properties: {
            office: officeParam(),
            query: { type: "string", description: "Client or position search." },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_leaderboard",
        description: "Recruiter fill leaderboard and office heads for the current Arizona month or week.",
        parameters: {
          type: "object",
          properties: {
            period: { type: "string", enum: ["month", "week"], description: "Defaults to month." },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_fill_events",
        description: "Fill events for the current Arizona month, optionally filtered by office or recruiter name.",
        parameters: {
          type: "object",
          properties: {
            office: officeParam(),
            recruiter: { type: "string", description: "Recruiter name or id." },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_wins",
        description: "Wins and saved jobs we filled. Competitor pulls are not wins.",
        parameters: {
          type: "object",
          properties: {
            office: officeParam(),
            query: { type: "string" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_lost_report",
        description: "Orders a competitor filled. Includes office and client totals.",
        parameters: {
          type: "object",
          properties: {
            office: officeParam(),
            month: { type: "string", description: "YYYY-MM in Arizona time, or all." },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "list_recruiters",
        description: "Current recruiter names, ids, and offices.",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_add_order",
        description: "Propose adding an open order. Does not save until staff confirm.",
        parameters: {
          type: "object",
          required: ["office", "client", "position", "payRate", "shift", "openings", "recruiter"],
          properties: {
            office: { type: "string", enum: ["tempe", "mesa"] },
            client: { type: "string" },
            position: { type: "string" },
            payRate: { type: "string" },
            shift: { type: "string" },
            openings: { type: "integer" },
            filled: { type: "integer" },
            recruiter: { type: "string", description: "Recruiter name or id who opened the order." },
            dateOpened: { type: "string", description: "YYYY-MM-DD. Defaults to today in Arizona." },
            notes: { type: "string" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_update_order",
        description: "Propose updating fields on an existing order. Does not save until staff confirm.",
        parameters: {
          type: "object",
          properties: {
            orderId: { type: "string" },
            client: { type: "string" },
            position: { type: "string" },
            office: { type: "string", enum: ["tempe", "mesa"] },
            payRate: { type: "string" },
            shift: { type: "string" },
            openings: { type: "integer" },
            filled: { type: "integer" },
            recruiter: { type: "string" },
            dateOpened: { type: "string" },
            notes: { type: "string" },
            matchClient: { type: "string" },
            matchPosition: { type: "string" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_record_fill",
        description: "Propose recording one fill / placement. Does not save until staff confirm.",
        parameters: {
          type: "object",
          required: ["recruiter"],
          properties: {
            orderId: { type: "string" },
            matchClient: { type: "string" },
            matchPosition: { type: "string" },
            office: { type: "string", enum: ["tempe", "mesa"] },
            recruiter: { type: "string", description: "Who placed the person." },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_mark_competitor_filled",
        description: "Propose marking an open order competitor filled. Does not save until staff confirm.",
        parameters: {
          type: "object",
          properties: {
            orderId: { type: "string" },
            matchClient: { type: "string" },
            matchPosition: { type: "string" },
            office: { type: "string", enum: ["tempe", "mesa"] },
          },
        },
      },
    },
  ];

  if (!iecAvailable) return tools;

  tools.push(
    {
      type: "function",
      function: {
        name: "list_iec_candidates",
        description: "List IEC candidates. Filter by stage, office, IEC interview date, confirmation, or name.",
        parameters: {
          type: "object",
          properties: {
            office: officeParam(),
            iecDate: { type: "string", description: "YYYY-MM-DD of the IEC interview." },
            stage: {
              type: "string",
              enum: [
                "express_scheduled",
                "iec_scheduled",
                "confirmed",
                "not_confirmed",
                "hired",
                "not_selected",
                "no_show",
                "withdrew",
                "start_confirmed",
                "all",
              ],
            },
            confirmationStatus: { type: "string", enum: ["pending", "confirmed", "declined"] },
            query: { type: "string" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_upcoming_iec_interviews",
        description:
          "Upcoming IEC interview days and who is confirmed, pending, or declined for those interviews.",
        parameters: {
          type: "object",
          properties: {
            office: officeParam(),
            iecDate: { type: "string", description: "Optional YYYY-MM-DD. Defaults to upcoming IEC days." },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "get_iec_info",
        description: "IEC interview info the desks share with candidates: address, days, dress code, prep.",
        parameters: { type: "object", properties: {} },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_add_iec_candidate",
        description: "Propose adding an IEC candidate. Does not save until staff confirm. Does not send texts.",
        parameters: {
          type: "object",
          required: ["firstName", "phone", "office", "recruiter"],
          properties: {
            firstName: { type: "string" },
            lastName: { type: "string" },
            phone: { type: "string" },
            email: { type: "string" },
            office: { type: "string", enum: ["tempe", "mesa"] },
            positionType: { type: "string", enum: ["gen_csr", "admissions", "financial_aid", "collections", "other"] },
            position: { type: "string" },
            payRate: { type: "string" },
            recruiter: { type: "string" },
            expressInterviewDate: { type: "string" },
            expressInterviewTime: { type: "string" },
            iecInterviewDate: { type: "string" },
            iecInterviewTime: { type: "string" },
            notes: { type: "string" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_update_iec_confirmation",
        description: "Propose setting an IEC candidate confirmation to pending, confirmed, or declined.",
        parameters: {
          type: "object",
          required: ["confirmationStatus"],
          properties: {
            candidateId: { type: "string" },
            name: { type: "string" },
            confirmationStatus: { type: "string", enum: ["pending", "confirmed", "declined"] },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "list_iec_pipeline",
        description: "List IEC pipeline people spoken to but not yet scheduled. Filter by tab or name.",
        parameters: {
          type: "object",
          properties: {
            tab: { type: "string", enum: ["active", "interested", "not_interested", "no_reply", "all"] },
            query: { type: "string" },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_text_iec_pipeline",
        description:
          "Draft a text to IEC pipeline candidates. Does not send until staff confirm. Message must be GSM-7, one segment, no emoji, no call-the-office wording. Use {first} for the first name.",
        parameters: {
          type: "object",
          required: ["message"],
          properties: {
            message: { type: "string", description: "SMS body. Use {first} for the first name." },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_import_iec_pipeline",
        description: "Propose adding spreadsheet rows to the IEC pipeline. Does not save or text until staff confirm.",
        parameters: {
          type: "object",
          required: ["rows"],
          properties: {
            rows: { type: "array", items: { type: "object" } },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "propose_set_iec_outcome",
        description: "Propose setting an IEC outcome and hire details. Does not send texts.",
        parameters: {
          type: "object",
          required: ["outcome"],
          properties: {
            candidateId: { type: "string" },
            name: { type: "string" },
            outcome: { type: "string", enum: ["pending", "hired", "not_selected", "no_show", "withdrew"] },
            hireDetails: {
              type: "object",
              properties: {
                startDate: { type: "string" },
                startTime: { type: "string" },
                arriveBy: { type: "string" },
                hours: { type: "string" },
                startContact: { type: "string" },
                reportToLocation: { type: "string" },
                payRate: { type: "string" },
                notes: { type: "string" },
              },
            },
          },
        },
      },
    },
  );
  return tools;
}

export async function createRuntime(now = new Date()): Promise<AssistantRuntime> {
  return {
    repo: getRepository(),
    iec: await loadIecAdapter(),
    now,
  };
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new BoardError("Those tool details were not valid.");
    }
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof BoardError) throw error;
    throw new BoardError("Those tool details were not valid.");
  }
}

function asOffice(value: unknown): OfficeId | "all" | undefined {
  if (value == null || value === "" || value === "all") return value === "all" ? "all" : undefined;
  if (typeof value === "string" && isOfficeId(value)) return value;
  throw new BoardError("Choose Tempe or Mesa.");
}

function textArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value.trim() : "";
}

function findRecruiter(state: BoardState, value: string): Recruiter {
  const needle = value.trim().toLowerCase();
  if (!needle) throw new BoardError("Choose a recruiter from the list.");
  const exact = state.recruiters.find(
    (person) => person.id === value.trim() || person.name.toLowerCase() === needle,
  );
  if (exact) return exact;
  const partial = state.recruiters.filter((person) => person.name.toLowerCase().includes(needle));
  if (partial.length === 1) return partial[0];
  throw new BoardError("Choose a recruiter from the list.");
}

function publicOrder(state: BoardState, order: Order) {
  return {
    id: order.id,
    office: order.office,
    officeName: OFFICES[order.office].short,
    client: order.client,
    position: order.position,
    payRate: order.payRate,
    shift: order.shift,
    openings: order.openings,
    filled: order.filled,
    spotsLeft: Math.max(0, order.openings - order.filled),
    recruiter: recruiterDisplayName(state, order.recruiterId),
    recruiterId: order.recruiterId,
    dateOpened: order.dateOpened,
    dateFilled: order.dateFilled,
    competitorFilledAt: order.competitorFilledAt,
    notes: order.notes,
    example: order.example,
  };
}

function findOrder(
  state: BoardState,
  args: Record<string, unknown>,
  predicate: (order: Order) => boolean,
): Order {
  const orderId = textArg(args, "orderId");
  if (orderId) {
    const order = state.orders.find((item) => item.id === orderId);
    if (!order) throw new BoardError("That order is no longer on the board.", 404);
    if (!predicate(order)) throw new BoardError("That order is not in the right status for this change.");
    return order;
  }
  const client = textArg(args, "matchClient") || textArg(args, "client");
  const position = textArg(args, "matchPosition") || textArg(args, "position");
  const office = asOffice(args.office);
  const query = `${client} ${position}`.trim();
  if (!query) throw new BoardError("Name the order by id, or by client and position.");
  const matches = state.orders.filter((order) => {
    if (!predicate(order)) return false;
    if (office && office !== "all" && order.office !== office) return false;
    return matchesJobQuery(order, query);
  });
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) throw new BoardError("No matching order is on the board.");
  throw new BoardError(
    `More than one order matches. Use the order id. Matches: ${matches
      .map((order) => `${order.id} ${order.position} at ${order.client}`)
      .join("; ")}`,
  );
}

function publicCandidate(candidate: IecCandidateView, state: BoardState) {
  return {
    id: candidate.id,
    name: `${candidate.firstName} ${candidate.lastName}`.trim(),
    phone: candidate.phone,
    office: candidate.office,
    position: candidate.position,
    recruiter: recruiterDisplayName(state, candidate.recruiterId),
    iecInterviewDate: candidate.iecInterviewDate,
    iecInterviewTime: candidate.iecInterviewTime,
    confirmationStatus: candidate.confirmationStatus,
    outcome: candidate.outcome,
    stage: candidate.stage,
    hireDetails: candidate.hireDetails,
  };
}

async function findCandidate(runtime: AssistantRuntime, args: Record<string, unknown>): Promise<IecCandidateView> {
  if (!runtime.iec) throw new BoardError("IEC tools are not available on this site yet.");
  const id = textArg(args, "candidateId");
  const listed = await runtime.iec.listCandidates();
  if (id) {
    const found = listed.find((item) => item.id === id);
    if (!found) throw new BoardError("That candidate is not on the IEC list.", 404);
    return found;
  }
  const name = textArg(args, "name").toLowerCase();
  if (!name) throw new BoardError("Name the candidate, or use the candidate id.");
  const matches = listed.filter((item) => `${item.firstName} ${item.lastName}`.toLowerCase().includes(name));
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) throw new BoardError("No matching IEC candidate.");
  throw new BoardError("More than one candidate matches. Use the candidate id.");
}

export async function runReadTool(
  runtime: AssistantRuntime,
  name: string,
  rawArgs: string,
): Promise<unknown> {
  const args = parseArgs(rawArgs);
  const state = await runtime.repo.read();
  const office = asOffice(args.office);

  if (name === "list_open_orders") {
    const query = textArg(args, "query");
    const orders = activeOrders(state, office && office !== "all" ? office : undefined)
      .filter((order) => matchesJobQuery(order, query))
      .map((order) => publicOrder(state, order));
    return { count: orders.length, orders };
  }

  if (name === "get_leaderboard") {
    const scores = scoreBoard(state, runtime.now);
    const period = textArg(args, "period") === "week" ? "week" : "month";
    return {
      period,
      today: formatPhoenixISODate(runtime.now),
      leader: scores.leader,
      tempe: {
        heads: period === "week" ? scores.tempe.weekHeads : scores.tempe.monthHeads,
        ordersFilled: period === "week" ? scores.tempe.weekOrders : scores.tempe.monthOrders,
      },
      mesa: {
        heads: period === "week" ? scores.mesa.weekHeads : scores.mesa.monthHeads,
        ordersFilled: period === "week" ? scores.mesa.weekOrders : scores.mesa.monthOrders,
      },
      recruiters: scores.recruiters.map((person) => ({
        name: person.name,
        office: person.office,
        heads: period === "week" ? person.weekHeads : person.monthHeads,
      })),
    };
  }

  if (name === "get_fill_events") {
    const month = currentPeriods(runtime.now).month;
    const recruiterNeedle = textArg(args, "recruiter").toLowerCase();
    const events = state.fillEvents
      .filter((event) => dayInPeriod(phoenixDayFromInstant(event.at), month))
      .filter((event) => (office && office !== "all" ? event.office === office : true))
      .filter((event) => {
        if (!recruiterNeedle) return true;
        const person = state.recruiters.find((item) => item.id === event.recruiterId);
        return (
          event.recruiterId === textArg(args, "recruiter") ||
          (person?.name.toLowerCase().includes(recruiterNeedle) ?? false)
        );
      })
      .map((event) => {
        const order = state.orders.find((item) => item.id === event.orderId);
        return {
          at: formatPrettyDateTime(event.at),
          office: event.office,
          recruiter: recruiterDisplayName(state, event.recruiterId),
          client: order?.client ?? "Order no longer on the board",
          position: order?.position ?? "",
        };
      });
    return { count: events.length, month: month.start.slice(0, 7), events };
  }

  if (name === "get_wins") {
    const query = textArg(args, "query");
    const rows = wins(state, office && office !== "all" ? office : undefined)
      .filter((order) => matchesJobQuery(order, query))
      .map((order) => publicOrder(state, order));
    const saved = state.orders
      .filter((order) => isSavedOrder(order) && (!office || office === "all" || order.office === office))
      .filter((order) => matchesJobQuery(order, query))
      .map((order) => ({
        ...publicOrder(state, order),
        savedKind: order.dateFilled ? "win" : isLostOrder(order) ? "competitor_filled" : "saved",
      }));
    return { wins: rows, savedJobs: saved };
  }

  if (name === "get_lost_report") {
    const month = textArg(args, "month") || "all";
    let rows = lostOrderRows(state);
    if (office && office !== "all") rows = rows.filter((row) => row.office === office);
    if (month !== "all") rows = rows.filter((row) => row.month === month);
    return {
      count: rows.length,
      officeTotals: lostOfficeTotals(rows),
      clientTotals: lostClientTotals(rows),
      orders: rows,
    };
  }

  if (name === "list_recruiters") {
    return {
      recruiters: state.recruiters.map((person) => ({
        id: person.id,
        name: person.name,
        office: person.office,
      })),
    };
  }

  if (name === "list_iec_candidates") {
    if (!runtime.iec) throw new BoardError("IEC tools are not available on this site yet.");
    const listed = await runtime.iec.listCandidates({
      office: office && office !== "all" ? office : undefined,
      iecDate: textArg(args, "iecDate") || undefined,
      stage: textArg(args, "stage") || undefined,
      query: textArg(args, "query") || undefined,
      confirmationStatus: textArg(args, "confirmationStatus") || undefined,
    });
    return { count: listed.length, candidates: listed.map((item) => publicCandidate(item, state)) };
  }

  if (name === "get_upcoming_iec_interviews") {
    if (!runtime.iec) throw new BoardError("IEC tools are not available on this site yet.");
    const today = formatPhoenixISODate(runtime.now);
    const requested = textArg(args, "iecDate");
    const days = requested ? [requested] : runtime.iec.upcomingInterviewDays(today, 6);
    const interviews = [];
    for (const day of days) {
      const listed = await runtime.iec.listCandidates({
        office: office && office !== "all" ? office : undefined,
        iecDate: day,
      });
      interviews.push({
        date: day,
        confirmed: listed.filter((item) => item.confirmationStatus === "confirmed").map((item) => publicCandidate(item, state)),
        pending: listed.filter((item) => item.confirmationStatus === "pending").map((item) => publicCandidate(item, state)),
        declined: listed.filter((item) => item.confirmationStatus === "declined").map((item) => publicCandidate(item, state)),
      });
    }
    return { today, interviews };
  }

  if (name === "get_iec_info") {
    if (!runtime.iec) throw new BoardError("IEC tools are not available on this site yet.");
    return runtime.iec.getInfo();
  }

  if (name === "list_iec_pipeline") {
    const { getPipelineRepository } = await import("../iecPipelineStore");
    const { filterPipeline, pipelineName } = await import("../iecPipeline");
    const tab = textArg(args, "tab") || "all";
    const people = filterPipeline((await getPipelineRepository().read()).people, {
      tab: tab as "active" | "interested" | "not_interested" | "no_reply" | "all",
      query: textArg(args, "query"),
    });
    return {
      count: people.length,
      people: people.slice(0, 40).map((person) => ({
        id: person.id,
        name: pipelineName(person),
        phone: person.phone,
        status: person.status,
        replyClass: person.replyClass,
        positionInterest: person.positionInterest,
      })),
    };
  }

  throw new BoardError("Unknown assistant tool.");
}

function pending(
  tool: string,
  args: Record<string, unknown>,
  title: string,
  summary: string,
  details: string[],
  now: Date,
): PendingWrite {
  return {
    id: `${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`,
    tool,
    args,
    title,
    summary,
    details,
    exp: now.getTime() + 15 * 60 * 1000,
  };
}

export async function proposeWrite(
  runtime: AssistantRuntime,
  name: string,
  rawArgs: string,
): Promise<PendingWrite> {
  const args = parseArgs(rawArgs);
  const state = await runtime.repo.read();

  if (name === "propose_add_order") {
    const recruiter = findRecruiter(state, textArg(args, "recruiter"));
    const input = parseOrderInput(
      {
        office: args.office,
        client: args.client,
        position: args.position,
        payRate: args.payRate,
        shift: args.shift,
        openings: args.openings,
        filled: args.filled ?? 0,
        recruiterId: recruiter.id,
        dateOpened: textArg(args, "dateOpened") || formatPhoenixISODate(runtime.now),
        notes: args.notes ?? "",
        logo: null,
      },
      state.recruiters,
      runtime.now,
    );
    return pending(
      name,
      { ...input },
      "Add order",
      `Add ${input.position} at ${input.client} in ${OFFICES[input.office].short}.`,
      [
        `Office: ${OFFICES[input.office].name}`,
        `Client: ${input.client}`,
        `Position: ${input.position}`,
        `Pay: ${input.payRate}`,
        `Shift: ${input.shift}`,
        `Openings: ${input.openings}`,
        `Filled: ${input.filled}`,
        `Opened by: ${recruiter.name}`,
        `Date opened: ${input.dateOpened}`,
        input.notes ? `Notes: ${input.notes}` : "Notes: none",
      ],
      runtime.now,
    );
  }

  if (name === "propose_update_order") {
    const order = findOrder(state, args, (item) => isOpenOrder(item) || Boolean(item.dateFilled));
    const recruiter = textArg(args, "recruiter")
      ? findRecruiter(state, textArg(args, "recruiter"))
      : state.recruiters.find((person) => person.id === order.recruiterId);
    if (!recruiter) throw new BoardError("Choose a recruiter from the list.");
    const input = parseOrderInput(
      {
        office: args.office ?? order.office,
        client: textArg(args, "client") || order.client,
        position: textArg(args, "position") || order.position,
        payRate: textArg(args, "payRate") || order.payRate,
        shift: textArg(args, "shift") || order.shift,
        openings: args.openings ?? order.openings,
        filled: args.filled ?? order.filled,
        recruiterId: recruiter.id,
        dateOpened: textArg(args, "dateOpened") || order.dateOpened,
        notes: args.notes === undefined ? order.notes : args.notes,
        logo: order.logo,
      },
      state.recruiters,
      runtime.now,
    );
    const details = [
      `Order: ${order.position} at ${order.client}`,
      input.office !== order.office ? `Office: ${OFFICES[order.office].short} → ${OFFICES[input.office].short}` : "",
      input.client !== order.client ? `Client: ${order.client} → ${input.client}` : "",
      input.position !== order.position ? `Position: ${order.position} → ${input.position}` : "",
      input.payRate !== order.payRate ? `Pay: ${order.payRate} → ${input.payRate}` : "",
      input.shift !== order.shift ? `Shift: ${order.shift} → ${input.shift}` : "",
      input.openings !== order.openings ? `Openings: ${order.openings} → ${input.openings}` : "",
      input.filled !== order.filled ? `Filled: ${order.filled} → ${input.filled}` : "",
      input.recruiterId !== order.recruiterId
        ? `Opened by: ${recruiterDisplayName(state, order.recruiterId)} → ${recruiter.name}`
        : "",
      input.dateOpened !== order.dateOpened ? `Date opened: ${order.dateOpened} → ${input.dateOpened}` : "",
      input.notes !== order.notes ? `Notes: ${input.notes || "none"}` : "",
    ].filter(Boolean);
    if (details.length === 1) throw new BoardError("No order fields would change.");
    return pending(
      name,
      { orderId: order.id, ...input },
      "Update order",
      `Update ${order.position} at ${order.client}.`,
      details,
      runtime.now,
    );
  }

  if (name === "propose_record_fill") {
    const order = findOrder(state, args, isOpenOrder);
    const recruiter = findRecruiter(state, textArg(args, "recruiter"));
    if (order.filled >= order.openings) throw new BoardError("That order is already filled.");
    return pending(
      name,
      { orderId: order.id, recruiterId: recruiter.id },
      "Record fill",
      `Record 1 fill on ${order.position} at ${order.client}, placed by ${recruiter.name}.`,
      [
        `Office: ${OFFICES[order.office].name}`,
        `Client: ${order.client}`,
        `Position: ${order.position}`,
        `Now: ${order.filled} of ${order.openings} filled`,
        `After confirm: ${order.filled + 1} of ${order.openings} filled`,
        `Placed by: ${recruiter.name}`,
      ],
      runtime.now,
    );
  }

  if (name === "propose_mark_competitor_filled") {
    const order = findOrder(state, args, isOpenOrder);
    return pending(
      name,
      { orderId: order.id },
      "Competitor filled",
      `Mark ${order.position} at ${order.client} competitor filled.`,
      [
        `Office: ${OFFICES[order.office].name}`,
        `Client: ${order.client}`,
        `Position: ${order.position}`,
        `Filled before pull: ${order.filled} of ${order.openings}`,
        "This is not a win. Empty openings do not add heads.",
      ],
      runtime.now,
    );
  }

  if (name === "propose_add_iec_candidate") {
    if (!runtime.iec) throw new BoardError("IEC tools are not available on this site yet.");
    const recruiter = findRecruiter(state, textArg(args, "recruiter"));
    const body = parseCandidateInput(
      {
        firstName: args.firstName,
        lastName: args.lastName,
        phone: args.phone,
        email: args.email ?? "",
        office: args.office,
        positionType: args.positionType,
        position: args.position ?? "",
        payRate: args.payRate ?? "",
        recruiterId: recruiter.id,
        expressInterviewDate: args.expressInterviewDate ?? null,
        expressInterviewTime: args.expressInterviewTime ?? null,
        iecInterviewDate: args.iecInterviewDate ?? null,
        iecInterviewTime: args.iecInterviewTime ?? null,
        notes: args.notes ?? "",
      },
      state.recruiters,
    );
    const { getIecRepository } = await import("../iecStore");
    const { priorForPersonFromEntries } = await import("../iecPrior");
    const prior = priorForPersonFromEntries((await getIecRepository().readPriorIndex()).entries, body);
    return pending(
      name,
      { ...body, priorSubmit: Boolean(prior) },
      "Add IEC candidate",
      `Add ${body.firstName} ${body.lastName} to the IEC list.`,
      [
        `Name: ${body.firstName} ${body.lastName}`,
        `Phone: ${body.phone}`,
        `Office: ${body.office}`,
        `Position: ${body.position}`,
        `Recruiter: ${recruiter.name}`,
        body.iecInterviewDate
          ? `IEC interview: ${body.iecInterviewDate} ${body.iecInterviewTime ?? ""}`.trim()
          : "IEC interview: not set",
        prior ? `previously submitted: 1` : "",
        prior ? prior.message : "",
        "This does not send a text.",
      ].filter(Boolean),
      runtime.now,
    );
  }

  if (name === "propose_update_iec_confirmation") {
    const candidate = await findCandidate(runtime, args);
    const status = textArg(args, "confirmationStatus");
    if (!["pending", "confirmed", "declined"].includes(status)) {
      throw new BoardError("Choose a valid confirmation status.");
    }
    return pending(
      name,
      { candidateId: candidate.id, confirmationStatus: status },
      "Update IEC confirmation",
      `Set ${candidate.firstName} ${candidate.lastName} to ${status}.`,
      [
        `Candidate: ${candidate.firstName} ${candidate.lastName}`,
        `Now: ${candidate.confirmationStatus}`,
        `After confirm: ${status}`,
        candidate.iecInterviewDate ? `IEC interview: ${candidate.iecInterviewDate}` : "IEC interview: not set",
      ],
      runtime.now,
    );
  }

  if (name === "propose_text_iec_pipeline") {
    if (!runtime.iec?.previewPipelineText) throw new BoardError("IEC tools are not available on this site yet.");
    const message = textArg(args, "message");
    const preview = await runtime.iec.previewPipelineText(message);
    return pending(
      name,
      { message },
      "Text IEC pipeline",
      `Send a text to ${preview.count} IEC pipeline candidate${preview.count === 1 ? "" : "s"}.`,
      [
        `Recipients: ${preview.count}`,
        `Skipped: ${preview.skipped}`,
        `Preview: ${preview.preview}`,
        "Nothing sends until you tap Confirm.",
      ],
      runtime.now,
    );
  }

  if (name === "propose_import_iec_pipeline") {
    if (!runtime.iec?.previewPipelineImport) throw new BoardError("IEC tools are not available on this site yet.");
    const rows = Array.isArray(args.rows) ? (args.rows as Record<string, string>[]) : [];
    const preview = await runtime.iec.previewPipelineImport(rows);
    return pending(
      name,
      { rows, priorSubmit: preview.previouslySubmitted.length > 0 },
      "Import pipeline spreadsheet",
      `Add ${preview.adds.length} people to the IEC pipeline.`,
      [
        `Adds: ${preview.adds.length}`,
        `Duplicates skipped: ${preview.duplicates.length}`,
        `Needs fixing: ${preview.needsFixing.length}`,
        `previously submitted: ${preview.previouslySubmitted.length}`,
        ...preview.needsFixing.slice(0, 8).map((row) => `Needs fixing, row ${row.row}: ${row.error}`),
        ...preview.adds.slice(0, 8).map((row) => `Add ${row.firstName} ${row.lastName} ${row.phone}`.trim()),
        "Import never sends a text.",
      ],
      runtime.now,
    );
  }

  if (name === "propose_set_iec_outcome") {
    const candidate = await findCandidate(runtime, args);
    const outcome = textArg(args, "outcome");
    if (!["pending", "hired", "not_selected", "no_show", "withdrew"].includes(outcome)) {
      throw new BoardError("Choose a valid outcome.");
    }
    const hireDetails =
      args.hireDetails && typeof args.hireDetails === "object" ? (args.hireDetails as Record<string, unknown>) : undefined;
    const details = [
      `Candidate: ${candidate.firstName} ${candidate.lastName}`,
      `Now: ${candidate.outcome}`,
      `After confirm: ${outcome}`,
    ];
    if (hireDetails) {
      for (const [key, value] of Object.entries(hireDetails)) {
        if (typeof value === "string" && value.trim()) details.push(`${key}: ${value.trim()}`);
      }
    }
    details.push("This does not send a text.");
    return pending(
      name,
      { candidateId: candidate.id, outcome, hireDetails: hireDetails ?? null },
      "Set IEC outcome",
      `Set ${candidate.firstName} ${candidate.lastName} outcome to ${outcome.replace("_", " ")}.`,
      details,
      runtime.now,
    );
  }

  throw new BoardError("Unknown assistant write.");
}

export async function executeConfirmedWrite(runtime: AssistantRuntime, pendingWrite: PendingWrite) {
  const { tool, args } = pendingWrite;
  if (tool === "propose_add_order") {
    return runtime.repo.createOrder(args);
  }
  if (tool === "propose_update_order") {
    const orderId = typeof args.orderId === "string" ? args.orderId : "";
    return runtime.repo.updateOrder(orderId, args);
  }
  if (tool === "propose_record_fill") {
    const orderId = typeof args.orderId === "string" ? args.orderId : "";
    const recruiterId = typeof args.recruiterId === "string" ? args.recruiterId : "";
    return runtime.repo.fill(orderId, "increment", recruiterId);
  }
  if (tool === "propose_mark_competitor_filled") {
    const orderId = typeof args.orderId === "string" ? args.orderId : "";
    return runtime.repo.competitor(orderId, "mark");
  }
  if (!runtime.iec) throw new BoardError("IEC tools are not available on this site yet.");
  if (tool === "propose_add_iec_candidate") {
    const candidate = await runtime.iec.createCandidate(args);
    return { candidate };
  }
  if (tool === "propose_update_iec_confirmation") {
    const id = typeof args.candidateId === "string" ? args.candidateId : "";
    const candidate = await runtime.iec.updateCandidate(id, { confirmationStatus: args.confirmationStatus });
    return { candidate };
  }
  if (tool === "propose_text_iec_pipeline") {
    if (!runtime.iec?.sendPipelineText) throw new BoardError("IEC tools are not available on this site yet.");
    const message = typeof args.message === "string" ? args.message : "";
    return runtime.iec.sendPipelineText(message);
  }
  if (tool === "propose_import_iec_pipeline") {
    if (!runtime.iec?.importPipelineRows) throw new BoardError("IEC tools are not available on this site yet.");
    const rows = Array.isArray(args.rows) ? (args.rows as Record<string, string>[]) : [];
    return runtime.iec.importPipelineRows(rows);
  }
  if (tool === "propose_set_iec_outcome") {
    const id = typeof args.candidateId === "string" ? args.candidateId : "";
    const patch: Record<string, unknown> = { outcome: args.outcome };
    if (args.hireDetails) patch.hireDetails = args.hireDetails;
    const candidate = await runtime.iec.updateCandidate(id, patch);
    return { candidate };
  }
  throw new BoardError("Unknown assistant write.");
}

export function toolStatusLabel(name: string): string {
  if (name === "list_open_orders") return "Checking open orders…";
  if (name === "get_leaderboard") return "Checking the leaderboard…";
  if (name === "get_fill_events") return "Checking this month's fills…";
  if (name === "get_wins") return "Checking wins and saved jobs…";
  if (name === "get_lost_report") return "Checking lost orders…";
  if (name === "list_recruiters") return "Checking the recruiter list…";
  if (name.startsWith("list_iec") || name.startsWith("get_iec") || name.startsWith("get_upcoming_iec")) {
    return "Checking IEC…";
  }
  if (name === "propose_text_iec_pipeline") return "Drafting the pipeline text…";
  if (name === "propose_import_iec_pipeline") return "Checking the spreadsheet…";
  if (isWriteTool(name)) return "Preparing a confirmation…";
  return "Looking that up…";
}
