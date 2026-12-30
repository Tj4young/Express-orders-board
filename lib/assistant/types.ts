export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type ToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type LlmToolCall = {
  id: string;
  name: string;
  arguments: string;
};

export type LlmTurn = {
  content: string;
  toolCalls: LlmToolCall[];
};

export type LlmMessage =
  | { role: "system" | "user" | "assistant"; content: string; toolCalls?: LlmToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export type AssistantProviderName = "xai" | "openai" | "demo";

export type AssistantConfig = {
  provider: AssistantProviderName;
  model: string;
  apiKey: string;
  baseUrl: string;
  demo: boolean;
};

export type PendingWrite = {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  title: string;
  summary: string;
  details: string[];
  exp: number;
};

export type ConfirmationCard = {
  token: string;
  title: string;
  summary: string;
  details: string[];
};

export type StreamEvent =
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "confirmation"; confirmation: ConfirmationCard }
  | { type: "error"; error: string }
  | { type: "done"; demo?: boolean };

export type IecCandidateView = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  office: string;
  positionType: string;
  position: string;
  payRate: string;
  recruiterId: string;
  expressInterviewDate: string | null;
  expressInterviewTime: string | null;
  iecInterviewDate: string | null;
  iecInterviewTime: string | null;
  confirmationStatus: string;
  outcome: string;
  stage: string;
  hireDetails: Record<string, unknown> | null;
  notes: string;
};

export type IecAdapter = {
  listCandidates: (filters?: {
    office?: string;
    iecDate?: string;
    stage?: string;
    query?: string;
    confirmationStatus?: string;
  }) => Promise<IecCandidateView[]>;
  upcomingInterviewDays: (fromIsoDate: string, count?: number) => string[];
  getInfo: () => Promise<Record<string, unknown>>;
  createCandidate: (body: unknown) => Promise<IecCandidateView>;
  updateCandidate: (id: string, body: unknown) => Promise<IecCandidateView>;
  previewPipelineText?: (message: string) => Promise<{ count: number; preview: string; skipped: number }>;
  sendPipelineText?: (message: string) => Promise<{ sent: number; skipped: number; queued: boolean }>;
  previewPipelineImport?: (rows: Record<string, string>[]) => Promise<{
    adds: Array<Record<string, string>>;
    duplicates: Array<Record<string, string>>;
    bad: Array<{ row: number; error: string }>;
    needsFixing: Array<{ row: number; error: string }>;
    previouslySubmitted: Array<Record<string, string>>;
  }>;
  importPipelineRows?: (rows: Record<string, string>[]) => Promise<{ added: number; skipped: number }>;
};
