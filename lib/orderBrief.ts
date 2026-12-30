import { BoardError } from "./board";
import { OFFICES } from "./offices";
import type { OfficeId, Order } from "./types";

export type OrderBriefWebsiteKind = "site" | "search";

export type OrderBrief = {
  office: OfficeId;
  orderId: string;
  client: string;
  position: string;
  companySummary: string;
  websiteUrl: string;
  websiteLabel: string;
  websiteKind: OrderBriefWebsiteKind;
  idealCandidate: string[];
  generatedAt: string;
};

export type OrderBriefView = OrderBrief & {
  cached: boolean;
};

const BLOCKED_HOSTS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "company.com",
  "website.com",
  "yourcompany.com",
  "your-company.com",
  "placeholder.com",
  "google.com",
  "www.google.com",
  "bing.com",
  "yahoo.com",
  "localhost",
]);

export function normalizeBriefText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Cache identity: office + order id + job title. Client is included so a rename regenerates company notes. */
export function briefCacheKey(office: OfficeId, orderId: string, position: string, client: string): string {
  return [
    "express-order-brief:v1",
    office,
    orderId,
    encodeURIComponent(normalizeBriefText(position)),
    encodeURIComponent(normalizeBriefText(client)),
  ].join(":");
}

export function companySearchUrl(client: string, city: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(`${client} ${city}`.trim())}`;
}

export function searchLinkFor(order: Pick<Order, "client" | "office">): { url: string; label: string; kind: "search" } {
  const city = OFFICES[order.office].city;
  return {
    url: companySearchUrl(order.client, city),
    label: `Search Google for ${order.client}`,
    kind: "search",
  };
}

function hostnameOf(url: URL): string {
  return url.hostname.trim().toLowerCase().replace(/\.$/, "");
}

function looksLikeDomain(value: string): boolean {
  return /^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/i.test(value);
}

/** Accept a model URL only when it is a real http(s) site. Never invent or repair a guessed address. */
export function safeCompanyWebsite(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300) return null;
  if (/[\s<>"']/.test(trimmed)) return null;
  if (/^(javascript|data|file|about):/i.test(trimmed)) return null;

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (!looksLikeDomain(candidate.split("/")[0] ?? "")) return null;
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  const host = hostnameOf(parsed);
  if (!host || host === "localhost" || host.endsWith(".localhost")) return null;
  if (!host.includes(".")) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (BLOCKED_HOSTS.has(host) || BLOCKED_HOSTS.has(host.replace(/^www\./, ""))) return null;
  if (host.endsWith(".example") || host.endsWith(".invalid") || host.endsWith(".test")) return null;
  parsed.hash = "";
  return parsed.toString();
}

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function asBoolean(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return false;
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const source = (fenced?.[1] ?? trimmed).trim();
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new BoardError("The assistant didn't return a usable order brief. Try Refresh.", 502);
  }
  try {
    return JSON.parse(source.slice(start, end + 1)) as unknown;
  } catch {
    throw new BoardError("The assistant didn't return a usable order brief. Try Refresh.", 502);
  }
}

export function briefFromModel(raw: string, order: Order, generatedAt = new Date().toISOString()): OrderBrief {
  const parsed = extractJsonObject(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new BoardError("The assistant didn't return a usable order brief. Try Refresh.", 502);
  }
  const row = parsed as Record<string, unknown>;
  const companySummary = clip(row.companySummary ?? row.aboutCompany ?? row.company, 900);
  if (companySummary.length < 40) {
    throw new BoardError("The assistant didn't return a usable order brief. Try Refresh.", 502);
  }

  const bulletsRaw = Array.isArray(row.idealCandidate)
    ? row.idealCandidate
    : Array.isArray(row.candidate)
      ? row.candidate
      : [];
  const idealCandidate = bulletsRaw
    .map((item) => clip(item, 180))
    .filter((item) => item.length >= 8)
    .slice(0, 8);
  if (idealCandidate.length < 3) {
    throw new BoardError("The assistant didn't return a usable order brief. Try Refresh.", 502);
  }

  const confident = asBoolean(row.websiteConfident ?? row.confidentWebsite);
  const site = confident ? safeCompanyWebsite(row.websiteUrl ?? row.website) : null;
  const fallback = searchLinkFor(order);

  return {
    office: order.office,
    orderId: order.id,
    client: order.client,
    position: order.position,
    companySummary,
    websiteUrl: site ?? fallback.url,
    websiteLabel: site ? `${order.client} website` : fallback.label,
    websiteKind: site ? "site" : "search",
    idealCandidate,
    generatedAt,
  };
}

export function briefMatchesOrder(brief: OrderBrief, order: Order): boolean {
  return (
    brief.office === order.office &&
    brief.orderId === order.id &&
    normalizeBriefText(brief.position) === normalizeBriefText(order.position) &&
    normalizeBriefText(brief.client) === normalizeBriefText(order.client)
  );
}

export function parseOfficeParam(value: string | null): OfficeId {
  if (value === "tempe" || value === "mesa") return value;
  throw new BoardError("Choose Tempe or Mesa.");
}

export const BRIEF_NOT_CONFIGURED_MESSAGE =
  "Order briefs are not configured yet. Ask Tim to add the assistant API key in Vercel, then redeploy.";
