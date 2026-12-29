"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { chatExamples } from "./ChatSuggestions";
import { activeSurface, applyScreenReview, screenCommand, type ScreenList, type ScreenReview } from "./screenCommands";
import { useAction, useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { cancelsReview, words } from "@/lib/assistantLanguage";
import { isConvexError } from "@/lib/errors";

import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useLanguage } from "@/components/providers/LanguageProvider";

import { assistantNavigation, resolvePage } from "./assistantNavigation";
import { wordingFor } from "./standardWording";
import { appendDictation, deviceRecognizer, dictation, type Dictation } from "./deviceSpeech";
import { useVoiceNoteRecorder, type RecordedVoiceNote } from "./useVoiceNoteRecorder";
import { MAX_VOICE_NOTE_BYTES } from "./voiceNote";
import { closeExpenseAssistant, useExpenseAssistantState } from "./expenseAssistantStore";
type Entry = { id: number; user: boolean; text: string; editable: boolean };
type Pending = {
  kind: "review" | "clarify";
  batch?: true;
  proposalId: Id<"aiAssistantProposals">;
};
interface Props {
  orgId: Id<"organizations">;
  permissions: readonly string[];
  owner: boolean;
  voice: boolean;
  onExpenseForm: () => void;
}
export function useDealerChat({ orgId, permissions, owner, voice, onExpenseForm }: Readonly<Props>) {
  const { isRtl: ar, arabicWording, t } = useLanguage();
  const standard = ar && arabicWording === "standard";
  const { returnFocusTo } = useExpenseAssistantState();
  const router = useRouter();
  const send = useAction(api.dealerAssistant.send);
  const confirm = useMutation(api.dealerAssistant.confirm);
  const transcribe = useAction(api.aiAssistant.transcribeVoiceNote);
  const [text, setText] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [cancelOnly, setCancelOnly] = useState(false);
  const uncertain = useRef(false);
  const sending = useRef<{ message: string; id: string } | null>(null);
  const [screen, setScreen] = useState(false);
  const [review, setReview] = useState<ScreenReview | null>(null);
  const controls = useRef<ScreenList | undefined>(undefined);
  const layer = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  // Stay inside the active focus trap. The top layer escapes the transformed
  // and clipped containers used by dialogs, menus and select popovers.
  useLayoutEffect(() => {
    const el = layer.current;
    if (!screen || !el) return;
    if (!el.showPopover) {
      el.removeAttribute("popover");
      return;
    }
    try {
      if (!el.matches(":popover-open")) el.showPopover();
    } catch {
      el.removeAttribute("popover");
    }
    return () => {
      if (el.isConnected && el.matches(":popover-open")) el.hidePopover();
    };
  }, [screen, surface]);
  useEffect(() => {
    if (!screen) return;
    const sync = () => setSurface(activeSurface());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-hidden", "open", "data-state"],
    });
    // A mounted Radix surface can still be transparent during its opening animation.
    document.addEventListener("animationend", sync, true);
    document.addEventListener("transitionend", sync, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("animationend", sync, true);
      document.removeEventListener("transitionend", sync, true);
    };
  }, [screen]);
  // Moving between the chat and a page portal remounts the composer.
  // Wait for the previous focus scope to finish restoring focus.
  useEffect(() => {
    if (!screen) return;
    const frame = window.requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [screen, surface]);
  const closePanel = () => {
    const target = surface?.querySelector<HTMLElement>("button:not(:disabled),input:not(:disabled)") ?? returnFocusTo;
    closeExpenseAssistant();
    if (target?.isConnected) target.focus({ preventScroll: true });
  };
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const alive = useRef(true);
  const seq = useRef(0);
  const listing = useRef<string | undefined>(undefined);
  const inFlight = useRef(false);
  const current = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const l = wordingFor(ar, standard);
  const allowed = (p: string) => owner || permissions.includes(p);
  const standardNames = standard ? t : undefined;
  const access = useMemo(
    () => assistantNavigation(orgId, permissions, owner, standardNames),
    [orgId, permissions, owner, standardNames],
  );
  const examples = chatExamples(allowed, l);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (entries.length) current.current?.scrollIntoView?.({ block: "nearest" });
  }, [entries]);
  function append(user: boolean, value: string, editable = false) {
    const entry = { id: ++seq.current, user, text: value, editable };
    setEntries((old) => [...old, entry].slice(-40));
  }
  const voiceError = l(
    "Couldn’t transcribe. Try keyboard dictation or type instead.",
    "تعذّر تحويل الصوت. جرّب إملاء لوحة المفاتيح أو اكتب الرسالة.",
  );
  async function receive({ blob, mimeType, isCurrent }: RecordedVoiceNote) {
    if (!alive.current || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (!voice || !blob.size || blob.size > MAX_VOICE_NOTE_BYTES) throw Error();
      const audio = await blob.arrayBuffer();
      if (!alive.current || !isCurrent()) return;
      const response = await transcribe({ orgId, audio, mimeType });
      if (!alive.current || !isCurrent()) return;
      if (response?.status !== "ready" || !response.text.trim()) throw Error();
      setText((old) => appendDictation(old, response.text, !pending && !screen && !review));
      setNote(l("Check the transcript before sending.", "راجع النص قبل الإرسال."));
    } catch {
      if (alive.current && isCurrent()) setNote(voiceError);
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const recorder = useVoiceNoteRecorder({
    onRecorded: (note) => void receive(note),
    onError: () => setNote(voiceError),
  });
  const lang = ar ? "ar-JO" : "en-US";
  const localSpeech = useRef<Dictation | null>(null);
  const [listening, setListening] = useState(false);
  const [device, setDevice] = useState<{
    lang: string;
    engine: Awaited<ReturnType<typeof deviceRecognizer>>;
  } | null>(null);
  useLayoutEffect(() => {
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
  const locked = busy || recorder.state !== "idle" || recording;
  function record(mode: "native" | "service" = "native") {
    setNote("");
    if (localSpeech.current) {
      localSpeech.current.stop();
      return;
    }
    if (recorder.state === "recording") {
      recorder.stop();
      return;
    }
    if (!engine || mode === "service") {
      if (mode === "service" && voice) void recorder.start();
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
        setText((old) => appendDictation(old, transcript, !pending && !screen && !review));
        setNote(l("Check the transcript before sending.", "راجع النص قبل الإرسال."));
      });
      localSpeech.current = local;
      setListening(true);
      local.start();
    } catch {
      setListening(false);
      setNote(voiceError);
    }
  }
  function navigate(message: string) {
    const command = message.toLowerCase().trim();
    if (["pages", "الصفحات", "help", "مساعدة"].includes(command)) {
      const names = access.pages.map((page) => (ar ? page.ar : page.en));
      append(
        false,
        examples.join("\n") +
          "\n\n" +
          l("Say “go to” followed by a page name.", "احكِ «روح على» وبعدها اسم الصفحة.") +
          "\n" +
          names.join(" · "),
      );
      return true;
    }
    const name = /^(?:open|go to|افتح|روح على|انتقل إلى|انتقل الى)\s+(\S.*)$/u.exec(command)?.[1];
    if (
      !name ||
      ((command.startsWith("open ") || command.startsWith("افتح ")) &&
        /^(?:(?:a )?(?:(?:cash|financed) )?deal\b|صفق[ةه](?:\s|$))/iu.test(name))
    )
      return false;
    const href = resolvePage(access, name);
    if (href) {
      if (!screen) setScreen(true);
      controls.current = undefined;
      append(false, l("When the page opens, say “controls”.", "لما تفتح الصفحة، احكِ «الأزرار»."));
      router.push("/" + orgId + href);
    } else append(false, l("Type “pages” for the exact page names.", "اكتب «الصفحات» لعرض الأسماء المتاحة."));
    return true;
  }

  async function submit(input: string) {
    const message = input.trim();
    if (!message || message.length > 1000 || locked || inFlight.current) return;
    if (screen && ["move", "حرك", "حرّك"].includes(message.toLowerCase())) {
      movePanel();
      setText("");
      return;
    }
    setNote("");
    const cancelling = cancelsReview(message);
    if (!pending && sending.current && sending.current.message !== message) {
      if (cancelling) {
        sending.current = null;
        setText("");
        append(false, l("Stopped waiting. No approval was sent.", "تم إيقاف الانتظار. ما تم إرسال موافقة."));
      } else {
        setNote(l("Retry the same text or say Cancel to stop waiting.", "أعد نفس النص أو قل إلغاء لإيقاف الانتظار."));
      }
      return;
    }
    if (cancelOnly && !cancelling) {
      setNote(l("Retry cancellation only.", "أعد الإلغاء فقط."));
      return;
    }
    append(true, message);
    setText("");
    const local = message.toLowerCase();
    if (screen) {
      if (review) {
        if (cancelling) {
          setReview(null);
          append(false, l("Cancelled.", "ألغيت الطلب."));
          return;
        }
        if (!["اعتمد", "confirm"].includes(local)) {
          append(false, review.description + "\n" + l("Confirm or cancel first.", "اعتمد أو ألغِ الطلب أولاً."));
          return;
        }
        setReview(null);
        controls.current = undefined;
        let sent = false;
        try {
          sent = applyScreenReview(review, access);
        } catch {
          sent = false;
        }
        append(
          false,
          sent
            ? l("Command sent. Check the result on the page.", "انبعت الأمر. راجع النتيجة على الصفحة.")
            : l("The control changed or is unavailable. Check again.", "تغيّر العنصر أو لم يعد متاحاً. راجع الصفحة."),
        );
        return;
      }
      if (["chat", "محادثة", "المحادثة"].includes(local) && !activeSurface()) {
        setScreen(false);
        append(false, l("Back in chat. What can I help with at your dealership?", "رجعنا للمحادثة. شو بدّك أساعدك فيه بالمعرض؟"));
        return;
      }
      if (!activeSurface() && /^(?:go to |روح على |انتقل إلى |انتقل الى |pages$|الصفحات$)/iu.test(message) && navigate(message)) return;
      const result = screenCommand(message, access, ar, controls.current, standard);
      controls.current = result.listing;
      setReview(result.review ?? null);
      append(false, result.text);
      return;
    }
    if (!pending && ["screen", "الشاشة", "الشاشه"].includes(local)) {
      controls.current = undefined;
      setScreen(true);
      append(
        false,
        l(
          "Say “controls” to see the available choices. Then say “use 2” or “fill 2 with Ali”. Say “more” for the next group or “chat” to return.",
          "احكِ «الأزرار» لعرض الخيارات، بعدها «اختر ٢» أو «عبّي ٢ بقيمة علي». احكِ «المزيد» لباقي الخيارات أو «محادثة» للرجوع.",
        ),
      );
      return;
    }
    if (!pending && allowed("create:expenses") && ["detailed expense form", "نموذج المصروف التفصيلي"].includes(local)) {
      onExpenseForm();
      return;
    }
    if (!pending && /^(?:controls|fields|الأزرار|الازرار|الحقول)(?:\s|$)/u.test(local)) {
      controls.current = undefined;
      setScreen(true);
      window.requestAnimationFrame(() => {
        if (!alive.current) return;
        const result = screenCommand(message, access, ar, undefined, standard);
        controls.current = result.listing;
        append(false, result.text);
      });
      return;
    }
    if (!pending && (greet(message) || navigate(message))) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (!pending && sending.current?.message !== message) sending.current = {message, id:crypto.randomUUID()};
      const response = pending
        ? await confirm({
            orgId,
            proposalId: pending.proposalId,
            command: message,
          })
        : await send({ orgId, message, ar, listing: listing.current, requestId:sending.current?.id });
      if (!alive.current) return;
      if (!response?.text?.trim()) throw Error();
      if (response.kind !== "processing") sending.current = null;
      listing.current = "listing" in response ? response.listing : undefined;
      setCancelOnly(false);
      uncertain.current = false;
      setPending("proposalId" in response ? response : null);
      append(false, response.text, !pending && response.kind === "blocked" && !("proposalId" in response));
    } catch (error) {
      if (alive.current) {
        if (pending && (cancelling || pending.kind === "clarify" || /^(change|edit|عدل|غير)(?: |$)/u.test(words(message)))) {
          setCancelOnly(true);
          append(false, !cancelling
            ? l("Edit not verified. Retry Cancel only. Then start with the corrected details.", "تعذّر تأكيد التعديل. أعد الإلغاء فقط ثم ابدأ بالتفاصيل الصحيحة.")
            : l("Cancellation not verified. Retry Cancel only.", "تعذّر تأكيد الإلغاء. أعد الإلغاء فقط."));
          return;
        }
        if (pending && isConvexError(error) && !uncertain.current) {
          setPending(null);
          append(false, l("The request was refused. No changes were saved.", "رُفض الطلب. لم يُحفظ أي بند."));
          return;
        }
        if (pending) uncertain.current = true;
        if (pending?.batch) {
          append(false, l(
            "I couldn’t verify the result. Check the register. Retry only this list with “confirm all”, never as a new request.",
            "تعذّر التحقق من النتيجة. راجع السجل ثم أعد «اعتمد الكل» لنفس القائمة فقط، ولا تنشئ طلباً جديداً.",
          ));
          return;
        }
        if (pending?.kind === "review") {
          append(false, l("I couldn’t verify the result. Check the record and retry this confirmation only.",
            "تعذّر التحقق من النتيجة. راجع السجل وأعد تأكيد نفس الطلب فقط."));
          return;
        }
        setPending(null);
        append(
          false,
          l(
            "I couldn’t verify that request. Check the record before starting again.",
            "ما قدرت أتحقق من الطلب. راجع السجل قبل ما تبدأ من جديد.",
          ),
        );
      }
    } finally {
      inFlight.current = false;
      // A reply is announced without interrupting a keyboard reader or
      // moving focus away from the dashboard field they resumed editing.
      if (alive.current) setBusy(false);
    }
  }
  function movePanel() {
    setAbove(!above);
    setNote(above ? l("Moved to the bottom.", "نقلت المحادثة لتحت.") : l("Moved to the top.", "نقلت المحادثة لفوق."));
  }
  function greet(message: string) {
    if (!/^(?:hi|hello|hey|مرحبا|اهلا|هلا|السلام عليكم)[!.؟]?$/u.test(words(message))) return false;
    const intro = l("Hi! What would you like to do in AutoFlow? Try one of these.", "أهلاً! شو بدّك تعمل بأوتوفلو؟ جرّب واحد من هالطلبات.");
    append(false, [intro, ...examples.filter(example => !/\p{Nd}/u.test(example)).slice(0, 2)].join("\n"));
    return true;
  }
  return { ar, t, returnFocusTo, text, setText, entries, pending, cancelOnly, screen, review, layer, above, movePanel, surface, closePanel, busy, note, current, box, l, allowed, examples, recorder, listening, engine, recording, locked, record, submit };
}
