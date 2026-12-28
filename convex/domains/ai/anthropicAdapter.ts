import Anthropic from "@anthropic-ai/sdk";
import { parseModelOutput } from "./draftAnswers";
import { DRAFT_OUTPUT_SCHEMA } from "./draftPrompt";
import { EXPENSE_OUTPUT_SCHEMA } from "./expenseProposalPrompt";
import type {
  ConnectionTestResult,
  DraftProvider,
  DraftProviderFailureReason,
  DraftProviderRequest,
  DraftProviderResult,
  ExpenseProvider,
  ExpenseProviderResult,
  LeadReadingProvider,
} from "./provider";
import { LEAD_READING_OUTPUT_SCHEMA } from "./leadAgent/leadReadingPrompt";

export const ANTHROPIC_DRAFT_MODEL = "claude-opus-5-6";
export const ANTHROPIC_LEAD_READING_MODEL = "claude-haiku-5-5";

const MAX_OUTPUT_TOKENS = 8192;
const REQUEST_TIMEOUT_MS = 40_000;

/**
 * A fresh client per call. The endpoint, both credential options, the log
 * level and OpenTelemetry tracing are set explicitly, so the SDK reads no
 * environment variable for them: not ANTHROPIC_BASE_URL, ANTHROPIC_API_KEY,
 * ANTHROPIC_AUTH_TOKEN, ANTHROPIC_LOG nor ANTHROPIC_OPEN_TELEMETRY*. What stays
 * environment-controlled (SDK 1.12.0, client.js): ANTHROPIC_CUSTOM_HEADERS,
 * extra request headers a deployment administrator can set; there is no client
 * option that turns it off, and it cannot change the endpoint or the key.
 * The key lives only in this scope.
 */
export function createClient(apiKey: string, maxRetries = 1): Anthropic {
  return new Anthropic({
    apiKey,
    authToken: null,
    baseURL: "https://api.anthropic.com",
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries,
    logLevel: "off",
    openTelemetry: false,
  });
}

interface FailureClass {
  reason: DraftProviderFailureReason;
  /** Fixed label, so a minifier cannot change what is logged. */
  label: string;
  status: number | null;
}

function classifyError(error: unknown): FailureClass {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return { reason: "provider_auth", label: error instanceof Anthropic.AuthenticationError ? "AuthenticationError" : "PermissionDeniedError", status: error.status };
  }
  if (error instanceof Anthropic.RateLimitError) {
    return { reason: "provider_rate_limited", label: "RateLimitError", status: error.status };
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return { reason: "timeout", label: "APIConnectionTimeoutError", status: null };
  }
  if (error instanceof Anthropic.APIError) {
    return { reason: "provider_error", label: "APIError", status: error.status ?? null };
  }
  return { reason: "provider_error", label: "UnknownError", status: null };
}

/** Class label and HTTP status only. Never the error object, headers, request or key. */
function logFailure(failure: FailureClass): void {
  console.error("[aiDraft] provider failure", failure.label, failure.status ?? "none");
}

/** The last text block: with structured output, an earlier one can hold unfinished JSON. */
function lastText(message: Anthropic.Message): string | null {
  for (let index = message.content.length - 1; index >= 0; index -= 1) {
    const block = message.content[index];
    if (block?.type === "text") return block.text;
  }
  return null;
}

interface CallSettings {
  model: string;
  effort: "low" | "medium";
  maxTokens: number;
  /** SDK retries after the first attempt. */
  maxRetries: number;
}

const DRAFT_CALL: CallSettings = {
  model: ANTHROPIC_DRAFT_MODEL,
  effort: "medium",
  maxTokens: MAX_OUTPUT_TOKENS,
  maxRetries: 1,
};

// Haiku 5.5 thinks adaptively when `thinking` is omitted, and that counts toward max_tokens.
const LEAD_READING_CALL: CallSettings = {
  model: ANTHROPIC_LEAD_READING_MODEL,
  effort: "low",
  maxTokens: 4096,
  maxRetries: 0,
};

/**
 * The one provider call, with the model's JSON text unparsed. The model gets no tools and
 * answers in the shape of `schema` (structured output, `output_config.format`); what its
 * text means is for the caller's code to decide.
 */
async function callStructured(
  { apiKey, system, user }: DraftProviderRequest,
  schema: Record<string, unknown>,
  { model, effort, maxTokens, maxRetries }: CallSettings
): Promise<ExpenseProviderResult> {
  let message: Anthropic.Message;
  try {
    message = await createClient(apiKey, maxRetries).messages.create({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
      output_config: {
        effort,
        format: { type: "json_schema", schema },
      },
    });
  } catch (error) {
    const failure = classifyError(error);
    logFailure(failure);
    return { ok: false, reason: failure.reason };
  }

  if (message.stop_reason === "refusal") return { ok: false, reason: "refusal" };
  if (message.stop_reason === "max_tokens") return { ok: false, reason: "truncated" };
  // JSON output is usable only at end_turn. Any other stop, including Opus 5.6's
  // schema_enforcement_failed (HTTP 200), can carry missing or unfinished JSON.
  if (message.stop_reason !== "end_turn") return { ok: false, reason: "invalid_output" };

  const text = lastText(message);
  if (text === null) return { ok: false, reason: "invalid_output" };
  return {
    ok: true,
    text,
    model: message.model,
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
  };
}

export const anthropicDraftProvider: DraftProvider = async (request) => {
  const raw = await callStructured(request, DRAFT_OUTPUT_SCHEMA, DRAFT_CALL);
  if (!raw.ok) return raw;
  const output = parseModelOutput(raw.text);
  if (!output) return { ok: false, reason: "invalid_output" };

  const result: DraftProviderResult = {
    ok: true,
    output,
    model: raw.model,
    inputTokens: raw.inputTokens,
    outputTokens: raw.outputTokens,
  };
  return result;
};

/** Expense assistant: same call, same model, the expense schema. The caller parses the text. */
export const anthropicExpenseProvider: ExpenseProvider = async (request) =>
  await callStructured(request, EXPENSE_OUTPUT_SCHEMA, DRAFT_CALL);

/** Lead agent: reads one customer message. The caller parses the text. */
export const anthropicLeadReadingProvider: LeadReadingProvider = async (request) =>
  await callStructured(request, LEAD_READING_OUTPUT_SCHEMA, LEAD_READING_CALL);

/** Anonymous ads comparisons. One structured call, with retries controlled by the daily claim. */
export async function writeAdExplanations(request: DraftProviderRequest, schema: Record<string, unknown>) {
  return await callStructured(request, schema, LEAD_READING_CALL);
}

/** Admin "test connection": can this key read the draft model? */
export async function testAnthropicConnection(args: { apiKey: string }): Promise<ConnectionTestResult> {
  try {
    await createClient(args.apiKey).models.retrieve(ANTHROPIC_DRAFT_MODEL);
    return { ok: true };
  } catch (error) {
    const failure = classifyError(error);
    logFailure(failure);
    if (failure.reason === "provider_auth") return { ok: false, code: "AUTH_FAILED" };
    if (failure.status === 404) return { ok: false, code: "MODEL_UNAVAILABLE" };
    return { ok: false, code: "PROVIDER_UNREACHABLE" };
  }
}
export async function extractAssistantFields(request: DraftProviderRequest, schema: Record<string, unknown>) {
  return await callStructured(request, schema, { ...DRAFT_CALL, maxRetries: 0, maxTokens: 2048 });
}

/** Same single, low-effort Claude call as the other short classifiers. */
export async function classifyAssistantQuestion(request: DraftProviderRequest, schema: Record<string, unknown>) {
  return await callStructured(request, schema, LEAD_READING_CALL);
}
