import "server-only";

import { BoardError } from "./board";
import { readAssistantConfig } from "./assistant/config";
import { createProviderClient, type LlmClient } from "./assistant/provider";
import { OFFICES } from "./offices";
import { BRIEF_NOT_CONFIGURED_MESSAGE, briefFromModel, type OrderBrief } from "./orderBrief";
import type { Order } from "./types";

let clientForTests: LlmClient | null = null;

export function setOrderBriefClientForTests(client: LlmClient | null) {
  clientForTests = client;
}

function demoBriefJson(order: Order): string {
  const city = OFFICES[order.office].city;
  const notes = order.notes.trim();
  return JSON.stringify({
    companySummary: `${order.client} is a client of Express Employment Professionals in ${city}. This sample brief is only for local demo mode. The live site writes a short summary of what the company does from the order and public knowledge.`,
    websiteUrl: null,
    websiteConfident: false,
    idealCandidate: [
      `Experience that matches ${order.position}`,
      `Able to work ${order.shift || "the posted shift"}`,
      notes ? `Comfortable with the posted notes: ${notes.slice(0, 80)}` : "Reliable attendance and a willingness to learn the client's process",
      "Clear communication with a recruiter and the floor lead",
    ],
    playbook: {
      screeningQuestions: [
        `Have you done ${order.position} work before?`,
        order.shift ? `Can you work ${order.shift}?` : "What shifts can you work?",
        "Do you have reliable transportation to the job site?",
      ],
      dealBreakers: [
        "Cannot work the posted shift",
        notes ? `Does not meet the posted notes: ${notes.slice(0, 70)}` : "No relevant work history for this role",
      ],
      sourcing: [
        `ZipRecruiter / Indeed: ${order.position}`,
        `Related titles: helper, associate, operator`,
      ],
      pitch: order.payRate
        ? `We're hiring a ${order.position} at ${order.client}, ${order.payRate}${order.shift ? `, ${order.shift}` : ""}.`
        : `We're hiring a ${order.position} at ${order.client}${order.shift ? `, ${order.shift}` : ""}.`,
    },
  });
}

function briefPrompt(order: Order): { system: string; user: string } {
  const office = OFFICES[order.office];
  return {
    system: [
      "You write short recruiter briefs for Express Employment Professionals.",
      "Return only JSON with keys companySummary, websiteUrl, websiteConfident, idealCandidate, and playbook.",
      "companySummary is 2 to 4 plain-English sentences: industry, products or services, and location if known.",
      "idealCandidate is 4 to 7 short bullets: skills, experience, certifications, shift or physical needs, and soft skills.",
      "playbook is an object with screeningQuestions (3 to 5 short phone-screen questions for this job), dealBreakers (2 to 5 red flags), sourcing (2 to 5 bullets with ZipRecruiter or Indeed keywords, job titles to search, and related roles to pull from), and pitch (one line to sell the job).",
      "Tailor every list to the job title and the order details.",
      "Use only the pay and shift given on the order. If pay is blank, do not invent a pay rate. Do not invent client facts that are not on the order or widely known.",
      "websiteConfident is true only when you are sure of the official company website.",
      "If you are not sure, set websiteUrl to null and websiteConfident to false. Never guess or invent a URL.",
      "Do not mention Tempe data on a Mesa order or Mesa data on a Tempe order.",
    ].join(" "),
    user: JSON.stringify({
      office: office.name,
      city: office.city,
      client: order.client,
      position: order.position,
      payRate: order.payRate,
      shift: order.shift,
      openings: order.openings,
      notes: order.notes,
    }),
  };
}

export async function generateOrderBrief(order: Order): Promise<OrderBrief> {
  const config = readAssistantConfig();
  if (config?.demo) {
    return briefFromModel(demoBriefJson(order), order);
  }
  if (!config && !clientForTests) {
    throw new BoardError(BRIEF_NOT_CONFIGURED_MESSAGE, 503);
  }

  const client = clientForTests ?? createProviderClient(config!);
  const prompt = briefPrompt(order);
  const turn = await client.complete({
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    tools: [],
    maxTokens: 1400,
  });
  if (!turn.content.trim()) {
    throw new BoardError("The assistant didn't return a usable order brief. Try Refresh.", 502);
  }
  return briefFromModel(turn.content, order);
}
