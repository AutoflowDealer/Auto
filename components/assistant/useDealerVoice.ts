"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { useDealerChat } from "./useDealerChat";
import { appendDictation } from "./deviceSpeech";
import { useVoiceNoteRecorder } from "./useVoiceNoteRecorder";
import { browserCanRecordVoice, MAX_VOICE_NOTE_BYTES } from "./voiceNote";
import { localTranscript, UnsupportedChannels } from "./localVoice";
import { canReadAudioFile, canRecordLocally } from "./speechPreparation";

// A minute of 48 kHz stereo Float32 PCM is 23.04 MB before container
// overhead. This limit is only for our own on-device microphone recording.
const localCaptureBytes = 25_000_000;

function subscribeLanguage(onChange: () => void) {
  window.addEventListener("languagechange", onChange);
  return () => window.removeEventListener("languagechange", onChange);
}

function preferredLanguage() {
  for (const locale of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = locale?.split("-", 1)[0]?.toLowerCase();
    if (code === "ar" || code === "en") return code;
  }
  return undefined;
}

// Local dictation contributes editable text only. The existing chat owns all
// submissions, native browser dictation and any explicitly chosen server recording.
export function useDealerVoice(chat: ReturnType<typeof useDealerChat>, voice: boolean) {
  const { ar, l, setText } = chat;
  const uiLanguage = ar ? "ar" : "en";
  const [chosen, setChosen] = useState<"ar" | "en" | "service">();
  // Browser language discovery must never change an explicit server choice, or vice versa.
  const allowService = voice;
  if (!allowService && chosen === "service") setChosen(undefined);
  const cancelService = chat.recorder.cancel;
  useLayoutEffect(() => {
    if (!voice) cancelService();
  }, [voice, cancelService]);
  const preferred = useSyncExternalStore(subscribeLanguage, preferredLanguage, () => undefined);
  const [captureLanguage, setCaptureLanguage] = useState<"ar" | "en">(uiLanguage);
  const [transcribing, setTranscribing] = useState(false);
  const [note, setNote] = useState("");
  const alive = useRef(true);
  const decoding = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      decoding.current?.abort();
    };
  }, []);

  async function receive(blob: Blob, language: "ar" | "en", maxBytes: number) {
    if (!alive.current) return;
    setTranscribing(true);
    try {
      if (!blob.size || blob.size > maxBytes) throw new Error("Invalid recording size");
      const audio = await blob.arrayBuffer();
      if (!alive.current) return;
      const controller = new AbortController();
      decoding.current = controller;
      setNote(l("Preparing on-device speech…", "جارٍ تجهيز التعرّف على الصوت على جهازك…"));
      const transcript = await localTranscript(audio, language, controller.signal, () => {
        if (alive.current) setNote(l("Transcribing on this device…", "جارٍ تحويل الصوت إلى نص على جهازك…"));
      });
      if (!alive.current) return;
      const standalone = !chat.pending && !chat.screen && !chat.review;
      setText((old) => appendDictation(old, transcript, standalone));
      setNote(l("Check the transcript before sending.", "راجع النص قبل الإرسال."));
    } catch (error) {
      if (alive.current) setNote(error instanceof UnsupportedChannels
        ? l("Use a mono or stereo recording.", "اختر تسجيلًا صوتيًا بقناة واحدة أو قناتين.")
        : l("Couldn’t transcribe. Try keyboard dictation or type instead.", "تعذّر تحويل الصوت. جرّب إملاء لوحة المفاتيح أو اكتب الرسالة."));
    } finally {
      decoding.current = null;
      if (alive.current) setTranscribing(false);
    }
  }
  const recorder = useVoiceNoteRecorder({
    localOnly: true,
    onRecorded: ({ blob }) => void receive(blob, captureLanguage, localCaptureBytes),
    onError: (kind) => {
      if (kind === "blocked") setNote(l("Allow microphone access in site settings and try again.", "اسمح للميكروفون من إعدادات الموقع وحاول مرة ثانية."));
      else if (kind === "no_microphone") setNote(l("Connect a microphone and try again.", "وصّل ميكروفون وحاول مرة ثانية."));
      else setNote(l("Recording is unavailable in this browser.", "التسجيل غير متاح في هذا المتصفح."));
    },
  });
  const canCapture = canRecordLocally();
  const canReadFile = canReadAudioFile();
  const capturing = transcribing || recorder.state !== "idle";
  const locked = chat.locked || capturing;
  // A preference change only applies to the next clip. Native-only fallback
  // uses the language pack already checked by useDealerChat.
  const speechLanguage = capturing ? captureLanguage
    : chosen ?? (canReadFile || !chat.engine ? preferred ?? uiLanguage : uiLanguage);
  // File selection is local only. Never pass a file to the service recorder,
  // even when server transcription is available to this employee.
  function readRecording(file: File) {
    if (locked || !canReadFile || speechLanguage === "service") return;
    const audio = file.type ? file.type.startsWith("audio/") : /\.(?:m4a|mp3|ogg|wav|webm)$/iu.test(file.name);
    if (!audio || !file.size || file.size > MAX_VOICE_NOTE_BYTES) {
      setNote(l("Choose an audio recording up to 1 MB and one minute.", "اختر تسجيلًا صوتيًا حتى ميغابايت واحد ودقيقة واحدة."));
      return;
    }
    setCaptureLanguage(speechLanguage);
    void receive(file, speechLanguage, MAX_VOICE_NOTE_BYTES);
  }
  function record() {
    if (recorder.state === "recording") return recorder.stop();
    if (chat.recording) return chat.record();
    if (locked) return;
    setNote("");
    if (speechLanguage === "service" && voice && browserCanRecordVoice()) return chat.record("service");
    if (speechLanguage !== "service" && canCapture) {
      setCaptureLanguage(speechLanguage);
      void recorder.start();
      return;
    }
    if (chat.engine && speechLanguage === uiLanguage) return chat.record();
    setNote(l("Recording is unavailable in this browser.", "التسجيل غير متاح في هذا المتصفح."));
  }
  async function submit(message: string) {
    if (locked) return;
    setNote("");
    // Send and Cancel can disappear or become disabled. Move focus while
    // the user is invoking them, never when the network reply arrives.
    chat.box.current?.focus({ preventScroll: true });
    await chat.submit(message);
  }
  function movePanel() {
    setNote("");
    chat.movePanel();
  }
  return {
    movePanel,
    readRecording,
    recorder: recorder.state === "idle" ? chat.recorder : recorder,
    recording: chat.recording || recorder.state === "recording",
    note: note || chat.note,
    canReadFile, speechLanguage, setSpeechLanguage: setChosen, allowService, locked, record, transcribing, submit,
  };
}
