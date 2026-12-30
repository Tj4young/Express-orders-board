import type { LlmClient } from "./provider";
import type { LlmMessage } from "./types";

function lastUser(messages: LlmMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === "user") return message.content.toLowerCase();
  }
  return "";
}

function lastToolPayload(messages: LlmMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === "tool") return message.content;
  }
  return "";
}

function summarizeOrders(raw: string): string {
  try {
    const data = JSON.parse(raw) as { count?: number; orders?: Array<Record<string, unknown>> };
    const orders = data.orders ?? [];
    if (orders.length === 0) return "No open orders match that right now.";
    const lines = orders.slice(0, 8).map((order) => {
      return `${order.officeName}: ${order.position} at ${order.client} — ${order.filled} of ${order.openings} filled`;
    });
    return `${data.count ?? orders.length} open order${(data.count ?? orders.length) === 1 ? "" : "s"}:\n${lines.join("\n")}`;
  } catch {
    return "I couldn't read the open orders list.";
  }
}

function summarizeLeaderboard(raw: string): string {
  try {
    const data = JSON.parse(raw) as {
      recruiters?: Array<{ name: string; heads: number; office: string }>;
    };
    const top = data.recruiters?.[0];
    if (!top) return "No fills are on the board this month yet.";
    const rest = (data.recruiters ?? [])
      .slice(1, 4)
      .map((person) => `${person.name} ${person.heads}`)
      .join(", ");
    return `${top.name} filled the most this month with ${top.heads} ${top.heads === 1 ? "head" : "heads"}.${
      rest ? ` Next: ${rest}.` : ""
    }`;
  } catch {
    return "I couldn't read the leaderboard.";
  }
}

/** Deterministic stand-in used only when ASSISTANT_DEMO=1 and no live key is required. */
export function createDemoClient(): LlmClient {
  return {
    async complete({ messages, onDelta }) {
      const toolResult = lastToolPayload(messages);
      const asked = lastUser(messages);
      const sawTool = messages.some((message) => message.role === "tool");

      if (!sawTool) {
        if (asked.includes("filled the most") || asked.includes("leaderboard") || asked.includes("who filled")) {
          return {
            content: "",
            toolCalls: [{ id: "demo_leaderboard", name: "get_leaderboard", arguments: "{\"period\":\"month\"}" }],
          };
        }
        if (asked.includes("add") && asked.includes("order")) {
          return {
            content: "",
            toolCalls: [
              {
                id: "demo_add",
                name: "propose_add_order",
                arguments: JSON.stringify({
                  office: asked.includes("tempe") ? "tempe" : "mesa",
                  client: "Demo Client",
                  position: "Warehouse Associate",
                  payRate: "$18.00/hr",
                  shift: "1st Shift",
                  openings: 2,
                  filled: 0,
                  recruiter: asked.includes("tempe") ? "Ivonne" : "Alex",
                  notes: "Sample write from the demo assistant.",
                }),
              },
            ],
          };
        }
        if (asked.includes("pipeline") && (asked.includes("text") || asked.includes("send"))) {
          return {
            content: "",
            toolCalls: [
              {
                id: "demo_pipeline_text",
                name: "propose_text_iec_pipeline",
                arguments: JSON.stringify({
                  message: "Hi {first}, Express Mesa here. IEC is hiring. Reply YES if you want an interview time.",
                }),
              },
            ],
          };
        }
        if (asked.includes("iec") || asked.includes("confirmed") || asked.includes("thursday")) {
          return {
            content: "",
            toolCalls: [{ id: "demo_iec", name: "list_iec_candidates", arguments: "{\"confirmationStatus\":\"confirmed\"}" }],
          };
        }
        const office = asked.includes("tempe") ? "tempe" : asked.includes("mesa") ? "mesa" : "all";
        return {
          content: "",
          toolCalls: [
            {
              id: "demo_orders",
              name: "list_open_orders",
              arguments: JSON.stringify({ office }),
            },
          ],
        };
      }

      let text = "Here's what the board shows.";
      if (messages.some((message) => message.role === "tool" && message.name === "get_leaderboard")) {
        text = summarizeLeaderboard(toolResult);
      } else if (messages.some((message) => message.role === "tool" && message.name === "list_open_orders")) {
        text = summarizeOrders(toolResult);
      } else if (messages.some((message) => message.role === "tool" && message.name === "list_iec_candidates")) {
        text = toolResult.includes("not available")
          ? "IEC tools are not on this site yet."
          : "Here's the IEC confirmation list from the tracker.";
      } else if (messages.some((message) => message.role === "assistant" && message.toolCalls?.some((call) => call.name.startsWith("propose_")))) {
        text = "Review the confirmation card. Nothing is saved until you tap Confirm.";
      } else if (toolResult.includes("waiting_for_confirmation")) {
        text = "Review the confirmation card. Nothing is saved until you tap Confirm.";
      }

      if (onDelta) onDelta(text);
      return { content: text, toolCalls: [] };
    },
  };
}
