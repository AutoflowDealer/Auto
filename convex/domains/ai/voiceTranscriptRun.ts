import { AppErrorCode, throwAppError } from "../../utils/errors";
import { sinkEgress } from "../../utils/egressSink";
import { transcriberFromEnv } from "./voiceTranscriptHttpAdapter";
import { checkVoiceNote, normalizeVoiceMimeType } from "./voiceTranscriptLimits";
import type { VoiceNoteResult, VoiceTranscriber } from "./voiceTranscriptProvider";

/**
 * One voice note, start to end. `authorize` is the internal mutation that runs the permission, gate and
 * rate-limit checks; it throws a coded refusal, which this function lets through. Then size and type,
 * then the egress sink (a sunk preview deployment makes no call, reported as transcriber_error like
 * any other transcriber that cannot be reached), then the one transcriber call. The audio is a local
 * value here and is dropped when this returns; nothing is stored, scheduled or logged.
 */
export async function runTranscribeVoiceNote(args: {
  authorize: () => Promise<unknown>;
  audio: ArrayBuffer;
  mimeType: string;
  transcriber?: VoiceTranscriber;
}): Promise<VoiceNoteResult> {
  await args.authorize();
  if (!checkVoiceNote(args.audio.byteLength, args.mimeType).ok) {
    throwAppError(AppErrorCode.VALIDATION_FAILED, "Record a voice note of up to about a minute.");
  }
  if (sinkEgress("ai", "aiAssistant.transcribeVoiceNote")) return { status: "failed", reason: "transcriber_error" };
  try {
    const transcriber = args.transcriber ?? transcriberFromEnv();
    if (!transcriber) return { status: "failed", reason: "transcriber_error" };
    const result = await transcriber({ audio: args.audio, mimeType: normalizeVoiceMimeType(args.mimeType) });
    return result.ok ? { status: "ready", text: result.text } : { status: "failed", reason: result.reason };
  } catch (error) {
    console.error("[voiceTranscript] transcriber call failed", error instanceof Error ? error.name : "unknown");
    return { status: "failed", reason: "transcriber_error" };
  }
}
