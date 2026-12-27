import { getValidatedEnv } from "../../utils/env";
import { MAX_TRANSCRIPT_CHARS } from "./voiceTranscriptLimits";
import type { VoiceTranscriber, VoiceTranscriptResult } from "./voiceTranscriptProvider";

const TRANSCRIBER_TIMEOUT_MS = 30_000;

function fail(reason: Extract<VoiceTranscriptResult, { ok: false }>["reason"]): VoiceTranscriptResult {
  return { ok: false, reason };
}

/** Fixed label and HTTP status only. Never the audio, the transcript, the address or the token. */
function logFailure(label: string, status: number | null): void {
  console.error("[voiceTranscript] transcriber failure", label, status ?? "none");
}

/**
 * Plain `fetch` to a speech-to-text service the platform runs. Request: POST the raw audio bytes with
 * `Content-Type` set to the recording's type, and `Authorization: Bearer <token>` only when a token is
 * set. Response: HTTP 200 with JSON `{ "text": string }`. Never throws.
 */
export function createHttpTranscriber(config: { url: string; token?: string; timeoutMs?: number }): VoiceTranscriber {
  return async (request) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? TRANSCRIBER_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = { "Content-Type": request.mimeType };
      if (config.token) headers.Authorization = `Bearer ${config.token}`;
      const response = await fetch(config.url, {
        method: "POST",
        redirect: "error",
        headers,
        body: request.audio,
        signal: controller.signal,
      });
      if (response.status !== 200) {
        logFailure("HttpStatus", response.status);
        return fail("transcriber_error");
      }
      const body: unknown = await response.json();
      const text = typeof body === "object" && body !== null ? (body as { text?: unknown }).text : undefined;
      if (typeof text !== "string") {
        logFailure("MalformedBody", response.status);
        return fail("transcriber_error");
      }
      const trimmed = text.trim();
      if (trimmed === "") return fail("no_speech");
      return { ok: true, text: trimmed.slice(0, MAX_TRANSCRIPT_CHARS) };
    } catch (error) {
      if (controller.signal.aborted) {
        logFailure("Timeout", null);
        return fail("timeout");
      }
      logFailure(error instanceof SyntaxError ? "MalformedBody" : "NetworkError", null);
      return fail("transcriber_error");
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * The transcriber the deployment is configured for: the URL must parse and be http or https, otherwise
 * (missing, blank or malformed) it is `not configured` and the adapter is never built. The environment
 * schema does not check the value, so a bad value turns voice off instead of failing other functions.
 * Never logs the value.
 */
export function readTranscriberConfig(): { url: string; token?: string } | null {
  const env = getValidatedEnv();
  // An endpoint alone says nothing about billing. Only enable the explicitly
  // self-hosted service. Audio cannot be classified until transcription.
  if (env.ASSISTANT_TRANSCRIBER_MODE !== "self_hosted") return null;
  const raw = env.ASSISTANT_TRANSCRIBER_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
  } catch {
    return null;
  }
  return { url: raw, token: env.ASSISTANT_TRANSCRIBER_TOKEN?.trim() || undefined };
}

/** True while the deployment names a usable transcriber. Voice is offered only then. */
export function isTranscriberConfigured(): boolean {
  return readTranscriberConfig() !== null;
}

/** The transcriber the deployment is configured for, or null. */
export function transcriberFromEnv(): VoiceTranscriber | null {
  const config = readTranscriberConfig();
  return config ? createHttpTranscriber(config) : null;
}
