/**
 * What a voice note may be. One place, imported by the door and by the tests.
 * The types are what MediaRecorder produces in Chrome, Edge and Firefox (webm, ogg) and Safari (mp4).
 */
export const MAX_VOICE_NOTE_BYTES = 1_000_000;

/** A transcript longer than this is cut. The screen applies its own, shorter, limit and shows it. */
export const MAX_TRANSCRIPT_CHARS = 4_000;

export const ALLOWED_VOICE_MIME_TYPES: readonly string[] = [
  "audio/webm",
  "audio/webm;codecs=opus",
  "audio/ogg",
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/mp4;codecs=mp4a.40.2",
];

/** Trimmed and lower-cased, the form the allow-list is compared in. */
export function normalizeVoiceMimeType(mimeType: string): string {
  return mimeType.trim().toLowerCase();
}

/** Size and type only; says nothing about what the audio contains. */
export function checkVoiceNote(byteLength: number, mimeType: string): { ok: boolean } {
  const sizeOk = byteLength >= 1 && byteLength <= MAX_VOICE_NOTE_BYTES;
  return { ok: sizeOk && ALLOWED_VOICE_MIME_TYPES.includes(normalizeVoiceMimeType(mimeType)) };
}
