/**
 * The screen's copy of the voice-note limits must equal the backend's
 * (`convex/domains/ai/voiceTranscriptLimits.ts`), which client code may not import.
 */
import { describe, expect, test } from "vitest";
import { ALLOWED_VOICE_MIME_TYPES, MAX_VOICE_NOTE_BYTES as BACKEND_MAX_BYTES, normalizeVoiceMimeType } from "@/convex/domains/ai/voiceTranscriptLimits";
import { MAX_VOICE_NOTE_BYTES, PREFERRED_VOICE_MIME_TYPES, formatElapsed, pickVoiceMimeType } from "./voiceNote";

describe("voice note limits on the screen", () => {
  test("the byte cap is the backend's", () => {
    expect(MAX_VOICE_NOTE_BYTES).toBe(BACKEND_MAX_BYTES);
  });

  test("every type the screen may ask for is one the backend accepts", () => {
    for (const type of PREFERRED_VOICE_MIME_TYPES) {
      expect(ALLOWED_VOICE_MIME_TYPES).toContain(normalizeVoiceMimeType(type));
    }
  });

  test("types are tried in order, and none supported lets the browser choose", () => {
    expect(pickVoiceMimeType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickVoiceMimeType((type) => type === "audio/ogg;codecs=opus" || type === "audio/mp4")).toBe("audio/ogg;codecs=opus");
    expect(pickVoiceMimeType(() => false)).toBe("");
  });

  test("elapsed time reads m:ss", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(9.9)).toBe("0:09");
    expect(formatElapsed(60)).toBe("1:00");
  });
});
