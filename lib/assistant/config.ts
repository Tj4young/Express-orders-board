import type { AssistantConfig, AssistantProviderName } from "./types";

const XAI_BASE = "https://api.x.ai/v1";
const OPENAI_BASE = "https://api.openai.com/v1";
const DEFAULT_XAI_MODEL = "grok-4.7";
const DEFAULT_OPENAI_MODEL = "gpt-4.1";

function trimEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function assistantProviderName(): AssistantProviderName {
  const raw = trimEnv("ASSISTANT_PROVIDER").toLowerCase();
  if (raw === "openai") return "openai";
  return "xai";
}

export function assistantDemoEnabled(): boolean {
  return trimEnv("ASSISTANT_DEMO") === "1" && process.env.NODE_ENV !== "production";
}

/** Server-only config. Never send this object to the client. */
export function readAssistantConfig(): AssistantConfig | null {
  if (assistantDemoEnabled()) {
    return {
      provider: "demo",
      model: "demo",
      apiKey: "",
      baseUrl: "",
      demo: true,
    };
  }

  const provider = assistantProviderName();
  const apiKey = provider === "openai" ? trimEnv("OPENAI_API_KEY") : trimEnv("XAI_API_KEY");
  if (!apiKey) return null;

  const model =
    trimEnv("ASSISTANT_MODEL") || (provider === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_XAI_MODEL);

  return {
    provider,
    model,
    apiKey,
    baseUrl: provider === "openai" ? OPENAI_BASE : XAI_BASE,
    demo: false,
  };
}

export function assistantIsConfigured(): boolean {
  return readAssistantConfig() !== null;
}

export const NOT_CONFIGURED_MESSAGE =
  "Assistant not configured yet. Ask Tim to add the assistant API key in Vercel, then redeploy.";
