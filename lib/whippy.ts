import "server-only";

import { BoardError } from "./board";

const BASE = "https://api.whippy.co/v1";
const TIMEOUT_MS = 8000;

export type WhippyChannel = {
  id: string;
  name: string;
  phone: string;
};

export type WhippySendResult = {
  id: string;
};

export type WhippyClient = {
  listChannels(): Promise<WhippyChannel[]>;
  sendSms(input: { from: string; to: string; body: string }): Promise<WhippySendResult>;
};

let override: WhippyClient | null = null;

export function setWhippyClientForTests(client: WhippyClient | null) {
  override = client;
}

function apiKey(overrideKey?: string): string {
  return (overrideKey ?? process.env.WHIPPY_API_KEY)?.trim() ?? "";
}

async function whippyFetch(path: string, init?: RequestInit, keyOverride?: string): Promise<unknown> {
  const key = apiKey(keyOverride);
  if (!key) throw new BoardError("WHIPPY_API_KEY is not set.", 503);
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        "X-WHIPPY-KEY": key,
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new BoardError("Whippy didn't respond. Try again in a moment.", 503);
  }
  const payload = (await response.json().catch(() => ({}))) as {
    data?: unknown;
    errors?: { description?: string }[];
    error?: string;
  };
  if (!response.ok) {
    const detail = payload.errors?.[0]?.description || payload.error || `Whippy returned ${response.status}.`;
    throw new BoardError(detail, response.status === 401 ? 503 : 502);
  }
  return payload;
}

function asChannel(value: unknown): WhippyChannel | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.phone !== "string") return null;
  return {
    id: row.id,
    name: typeof row.name === "string" ? row.name : row.phone,
    phone: row.phone,
  };
}

export function createWhippyClient(keyOverride?: string): WhippyClient {
  if (override) return override;
  return {
    async listChannels() {
      const payload = (await whippyFetch("/channels", undefined, keyOverride)) as { data?: unknown };
      const rows = Array.isArray(payload.data) ? payload.data : [];
      return rows.flatMap((row) => {
        const channel = asChannel(row);
        return channel ? [channel] : [];
      });
    },
    async sendSms(input) {
      if (!input.body.trim()) throw new BoardError("The text was empty.");
      if (input.body.length > 1000) throw new BoardError("Whippy texts must be 1000 characters or fewer.");
      const payload = (await whippyFetch("/messaging/sms", {
        method: "POST",
        body: JSON.stringify({ from: input.from, to: input.to, body: input.body }),
      }, keyOverride)) as { data?: { id?: unknown }; id?: unknown };
      const id =
        (payload.data && typeof payload.data === "object" && typeof payload.data.id === "string" && payload.data.id) ||
        (typeof payload.id === "string" ? payload.id : "");
      if (!id) throw new BoardError("Whippy sent the text but didn't return a message id.", 502);
      return { id };
    },
  };
}

export async function resolveWhippyFromPhone(client = createWhippyClient(), channelId?: string): Promise<string> {
  const configured = (channelId ?? process.env.WHIPPY_CHANNEL_ID)?.trim() ?? "";
  if (!configured) {
    throw new BoardError("WHIPPY_CHANNEL_ID is not set. List channels and save the Mesa channel id.", 503);
  }
  if (configured.startsWith("+") || /^\d{10,15}$/.test(configured)) return configured.startsWith("+") ? configured : `+${configured}`;
  const channels = await client.listChannels();
  const match = channels.find((channel) => channel.id === configured);
  if (!match) throw new BoardError("That Whippy channel id was not found.", 503);
  return match.phone;
}
