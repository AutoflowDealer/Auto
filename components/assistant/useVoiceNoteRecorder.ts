"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { MAX_RECORDING_MS, VOICE_AUDIO_BITS_PER_SECOND, pickVoiceMimeType } from "./voiceNote";

export type VoiceRecorderState = "idle" | "starting" | "recording";
export type VoiceRecorderError = "blocked" | "no_microphone" | "unavailable";

export interface RecordedVoiceNote {
  blob: Blob;
  /** Revocation or disposal also invalidates an already delivered Blob during async conversion. */
  isCurrent: () => boolean;
  /** The recorder's own type (what was actually encoded), else the type that was asked for. */
  mimeType: string;
}

interface VoiceNoteRecorderOptions {
  onRecorded: (note: RecordedVoiceNote) => void;
  onError: (error: VoiceRecorderError) => void;
}

export interface VoiceNoteRecorder {
  state: VoiceRecorderState;
  elapsedSeconds: number;
  /** Asks for the microphone (only ever from a click) and starts recording. A second call while busy does nothing. */
  start: () => Promise<void>;
  /** Stops recording; the note is handed to `onRecorded`. */
  stop: () => void;
  /** Stops recording and the microphone and discards the audio. Safe to call at any time. */
  cancel: () => void;
}

/**
 * getUserMedia's documented failures (MDN, MediaDevices.getUserMedia, Exceptions):
 * NotAllowedError (the person or a Permissions Policy blocked it; it replaced
 * SecurityError, which a browser may still use when media is disabled for the
 * document), NotFoundError / OverconstrainedError (no matching microphone).
 * Everything else (NotReadableError, AbortError, a recorder that cannot start)
 * is "voice is not working right now".
 */
function errorKind(error: unknown): VoiceRecorderError {
  const name = typeof error === "object" && error !== null ? (error as { name?: unknown }).name : undefined;
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no_microphone";
  return "unavailable";
}

function stopTracks(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * Recording mechanics for one voice note at a time (SCRUM-1039). Text, layout
 * and what happens to the note live in the assistant panel.
 *
 * - The microphone is requested only by `start`, which the panel calls from a click.
 * - The type is the first of `PREFERRED_VOICE_MIME_TYPES` the browser supports,
 *   at 32 kbps; the recording stops by itself at 60 s.
 * - Every track is stopped (MediaStreamTrack.stop) when recording stops, fails,
 *   is cancelled or the component unmounts, so the browser can release the
 *   microphone and turn its indicator off.
 * - A generation counter makes a cancelled recording inert: a microphone granted
 *   after `cancel` is released at once, and a late `stop` event hands nothing on.
 */
export function useVoiceNoteRecorder({ onRecorded, onError }: VoiceNoteRecorderOptions): VoiceNoteRecorder {
  const [state, setState] = useState<VoiceRecorderState>("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const handlers = useRef({ onRecorded, onError });
  useLayoutEffect(() => {
    handlers.current = { onRecorded, onError };
  });

  // Synchronous guard: two clicks in one tick both see state === "idle".
  const busy = useRef(false);
  const generation = useRef(0);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const tickTimer = useRef<number | undefined>(undefined);
  const limitTimer = useRef<number | undefined>(undefined);

  const clearTimers = useCallback(() => {
    window.clearInterval(tickTimer.current);
    window.clearTimeout(limitTimer.current);
    tickTimer.current = undefined;
    limitTimer.current = undefined;
  }, []);

  const stop = useCallback(() => {
    const current = recorder.current;
    if (current && current.state !== "inactive") current.stop();
  }, []);

  const cancel = useCallback(() => {
    generation.current += 1;
    clearTimers();
    const current = recorder.current;
    recorder.current = null;
    if (current && current.state !== "inactive") current.stop();
    stopTracks(stream.current);
    stream.current = null;
    busy.current = false;
    setState("idle");
  }, [clearTimers]);

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    generation.current += 1;
    const mine = generation.current;
    setState("starting");

    let granted: MediaStream;
    try {
      granted = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error: unknown) {
      if (generation.current !== mine) return;
      busy.current = false;
      setState("idle");
      handlers.current.onError(errorKind(error));
      return;
    }
    if (generation.current !== mine) {
      // Closed while the browser was asking: release the microphone at once.
      stopTracks(granted);
      return;
    }
    stream.current = granted;

    try {
      const chosen = pickVoiceMimeType((type) => MediaRecorder.isTypeSupported(type));
      const options: MediaRecorderOptions = chosen
        ? { mimeType: chosen, audioBitsPerSecond: VOICE_AUDIO_BITS_PER_SECOND }
        : { audioBitsPerSecond: VOICE_AUDIO_BITS_PER_SECOND };
      const next = new MediaRecorder(granted, options);
      const chunks: Blob[] = [];
      next.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      // The final dataavailable comes before stop (MediaStream Recording spec), so the chunks are complete here.
      next.onstop = () => {
        stopTracks(granted);
        if (generation.current !== mine) return;
        clearTimers();
        stream.current = null;
        recorder.current = null;
        busy.current = false;
        setState("idle");
        const mimeType = next.mimeType || chosen;
        handlers.current.onRecorded({
          blob: new Blob(chunks, mimeType ? { type: mimeType } : {}),
          mimeType,
          isCurrent: () => generation.current === mine,
        });
      };
      next.onerror = () => {
        if (generation.current !== mine) return;
        cancel();
        handlers.current.onError("unavailable");
      };
      recorder.current = next;
      next.start();
      const startedAt = Date.now();
      setElapsedSeconds(0);
      setState("recording");
      tickTimer.current = window.setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);
      limitTimer.current = window.setTimeout(stop, MAX_RECORDING_MS);
    } catch {
      // The recorder refused this stream or type: release the microphone and say voice is not working.
      cancel();
      handlers.current.onError("unavailable");
    }
  }, [cancel, clearTimers, stop]);

  // Leaving the page (or the panel unmounting) while recording releases the microphone.
  useLayoutEffect(() => cancel, [cancel]);

  return { state, elapsedSeconds, start, stop, cancel };
}
