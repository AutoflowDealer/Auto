/**
 * What the screen may send as a voice note (SCRUM-1039). The backend's own limits
 * live in `convex/domains/ai/voiceTranscriptLimits.ts`, which client code may not
 * import (quality/guardrails boundary), so the numbers are mirrored here and
 * `voiceNote.test.ts` pins them equal. The backend re-checks size and type itself;
 * these copies only spare a pointless upload and give a plain message.
 */

/** The transcribe door's byte cap (MAX_VOICE_NOTE_BYTES). */
export const MAX_VOICE_NOTE_BYTES = 1_000_000;

/** A recording stops by itself after this long. */
export const MAX_RECORDING_MS = 60_000;

/**
 * Asked for explicitly: at the browser's own default, Safari's AAC is far above
 * this and a minute would pass the byte cap. 32 kbps × 60 s ≈ 240 KB plus
 * container overhead, well inside it.
 */
export const VOICE_AUDIO_BITS_PER_SECOND = 32_000;

/**
 * Tried in this order with `MediaRecorder.isTypeSupported`: Opus in WebM
 * (Chrome, Edge, Firefox), WebM, Opus in Ogg (older Firefox), then MP4 (Safari).
 * Every entry is on the backend's allow-list (pinned by the test).
 */
export const PREFERRED_VOICE_MIME_TYPES: readonly string[] = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

/** The first preferred type this browser can record, or "" to let the browser choose. */
export function pickVoiceMimeType(isTypeSupported: (type: string) => boolean): string {
  return PREFERRED_VOICE_MIME_TYPES.find((type) => isTypeSupported(type)) ?? "";
}

/** Whether this browser can record at all: a microphone API and a recorder. */
export function browserCanRecordVoice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  return typeof navigator.mediaDevices?.getUserMedia === "function" && typeof window.MediaRecorder === "function";
}

/** Elapsed recording time as m:ss, in Western digits like the rest of the app's numbers. */
export function formatElapsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
