"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { deviceRecognizer, dictation, spokenCommand, type Dictation } from "./deviceSpeech";
import { useVoiceNoteRecorder, type RecordedVoiceNote } from "./useVoiceNoteRecorder";
import { browserCanRecordVoice, MAX_VOICE_NOTE_BYTES } from "./voiceNote";
import { localTranscript } from "./localVoice";

interface Options {
  orgId: Id<"organizations">;
  ar: boolean;
  voice: boolean;
  standalone: boolean;
  setText: Dispatch<SetStateAction<string>>;
  setNote: (note: string) => void;
}

export function useDealerVoice({ orgId, ar, voice, standalone, setText, setNote }: Readonly<Options>) {
  const l = (en: string, arabic: string) => ar ? arabic : en;
  const transcribe = useAction(api.aiAssistant.transcribeVoiceNote);
  const [chosenLanguage, setSpeechLanguage] = useState<"ar" | "en" | "service">();
  const speechLanguage = chosenLanguage === "service" && !voice ? (ar ? "ar" : "en") : chosenLanguage ?? (ar ? "ar" : "en");
  const captureLanguage = useRef(speechLanguage);
  const [transcribing, setTranscribing] = useState(false);
  const alive = useRef(true);
  const decoding = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      decoding.current?.abort();
    };
  }, []);
  function appendTranscript(transcript: string) {
    setText((old) => [old.trim(), spokenCommand(transcript, standalone && !old.trim())].filter(Boolean).join(" "));
    setNote(l("Check the transcript before sending.", "راجع النص قبل الإرسال."));
  }
  const voiceError = l(
    "Couldn’t transcribe. Try keyboard dictation or type instead.",
    "تعذّر تحويل الصوت. جرّب إملاء لوحة المفاتيح أو اكتب الرسالة.",
  );
  async function receive({ blob, mimeType }: RecordedVoiceNote) {
    if (!alive.current) return;
    setTranscribing(true);
    try {
      if (!blob.size || blob.size > MAX_VOICE_NOTE_BYTES) throw Error();
      const audio = await blob.arrayBuffer();
      if (!alive.current) return;
      let transcript: string;
      const language = captureLanguage.current;
      if (language === "service") {
        if (!voice) throw Error();
        const response = await transcribe({ orgId, audio, mimeType });
        if (response?.status !== "ready" || !response.text.trim()) throw Error();
        transcript = response.text;
      } else {
        const controller = new AbortController();
        decoding.current = controller;
        setNote(l("Preparing on-device speech… First use downloads about 102 MB.", "جارٍ تجهيز التعرّف على الصوت على جهازك… أول استخدام يحمّل حوالي ١٠٢ ميغابايت."));
        transcript = await localTranscript(audio, language, controller.signal, () => {
          if (alive.current) setNote(l("Transcribing on this device…", "جارٍ تحويل الصوت إلى نص على جهازك…"));
        });
      }
      if (!alive.current) return;
      appendTranscript(transcript);
    } catch {
      if (alive.current) setNote(voiceError);
    } finally {
      decoding.current = null;
      if (alive.current) {
        setTranscribing(false);
      }
    }
  }
  const recorder = useVoiceNoteRecorder({
    onRecorded: (note) => void receive(note),
    onError: (kind) => {
      if (kind === "blocked") setNote(l("Allow microphone access in site settings and try again.", "اسمح للميكروفون من إعدادات الموقع وحاول مرة ثانية."));
      else if (kind === "no_microphone") setNote(l("Connect a microphone and try again.", "وصّل ميكروفون وحاول مرة ثانية."));
      else setNote(l("Recording is unavailable in this browser.", "التسجيل غير متاح في هذا المتصفح."));
    },
  });
  const lang = speechLanguage === "ar" ? "ar-JO" : "en-US";
  const localSpeech = useRef<Dictation | null>(null);
  const [listening, setListening] = useState(false);
  const [device, setDevice] = useState<{
    lang: string;
    engine: Awaited<ReturnType<typeof deviceRecognizer>>;
  } | null>(null);
  useEffect(() => {
    let active = true;
    void deviceRecognizer(lang).then((engine) => {
      if (active) {
        setListening(false);
        setDevice({ lang, engine });
      }
    });
    return () => {
      active = false;
      localSpeech.current?.cancel();
      localSpeech.current = null;
    };
  }, [lang]);
  const engine = device?.lang === lang ? device.engine : null;
  const recording = recorder.state === "recording" || (listening && !!engine);
  const canCapture = browserCanRecordVoice() && typeof OfflineAudioContext === "function" && typeof Worker === "function";
  const locked = transcribing || recorder.state !== "idle" || recording;
  function record() {
    setNote("");
    if (localSpeech.current) {
      localSpeech.current.stop();
      return;
    }
    if (recorder.state === "recording") {
      recorder.stop();
      return;
    }
    if (canCapture || (speechLanguage === "service" && browserCanRecordVoice())) {
      captureLanguage.current = speechLanguage;
      void recorder.start();
      return;
    }
    if (!engine || speechLanguage === "service") {
      setNote(l("Recording is unavailable in this browser.", "التسجيل غير متاح في هذا المتصفح."));
      return;
    }
    try {
      const local = dictation(engine, lang, (transcript) => {
        localSpeech.current = null;
        if (!alive.current) return;
        setListening(false);
        if (!transcript) {
          setNote(voiceError);
          return;
        }
        appendTranscript(transcript);
      });
      localSpeech.current = local;
      setListening(true);
      local.start();
    } catch {
      localSpeech.current = null;
      setListening(false);
      setNote(voiceError);
    }
  }
  return { recorder, listening, canCapture, speechLanguage, setSpeechLanguage, recording, locked, record, transcribing };
}
