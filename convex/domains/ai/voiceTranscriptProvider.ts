import { v, type Infer } from "convex/values";

/** The reasons a transcription can end without text. */
export type VoiceFailureReason = "no_speech" | "transcriber_error" | "timeout";

export interface VoiceTranscriptRequest {
  audio: ArrayBuffer;
  mimeType: string;
}

export type VoiceTranscriptResult = { ok: true; text: string } | { ok: false; reason: VoiceFailureReason };

/** The seam: audio in, text or one fixed reason out. An implementation never throws. */
export type VoiceTranscriber = (request: VoiceTranscriptRequest) => Promise<VoiceTranscriptResult>;

/** What the public door returns. */
export const voiceNoteResultValidator = v.union(
  v.object({ status: v.literal("ready"), text: v.string() }),
  v.object({
    status: v.literal("failed"),
    reason: v.union(v.literal("no_speech"), v.literal("transcriber_error"), v.literal("timeout")),
  })
);
export type VoiceNoteResult = Infer<typeof voiceNoteResultValidator>;
