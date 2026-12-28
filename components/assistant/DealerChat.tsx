"use client";
import { useDealerChat } from "./useDealerChat";
import { useDealerVoice } from "./useDealerVoice";

import { ChatLayer } from "./ChatLayer";
import { ChatSuggestions } from "./ChatSuggestions";

import { ArrowUp, Mic, Square, Sparkles } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";

import { DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

import { formatElapsed } from "./voiceNote";

type Entry = { id: number; user: boolean; text: string };
interface Props {
  orgId: Id<"organizations">;
  permissions: readonly string[];
  owner: boolean;
  voice: boolean;
  onExpenseForm: () => void;
}
export function DealerChat(props: Readonly<Props>) {
  // A live change of authorization also ends the visibility of prior reads,
  // transcripts and pending reviews. Ignore ordering-only permission refreshes.
  const scope = JSON.stringify([props.orgId, props.owner, [...props.permissions].sort((a, b) => a.localeCompare(b, "en"))]);
  return <ChatSession key={scope} {...props} />;
}

function ChatSession({ orgId, permissions, owner, voice, onExpenseForm }: Readonly<Props>) {
  const chat = useDealerChat({ orgId, permissions, owner, voice, onExpenseForm });
  const { ar, t, returnFocusTo, text, setText, entries, pending, cancelOnly, screen, review, layer, above, setAbove, surface, closePanel, busy, current, box, l, allowed, examples, listening } = chat;
  const { note, recorder, canCapture, transcribing, speechLanguage, setSpeechLanguage, allowService, recording, locked, record, submit } = useDealerVoice(chat, voice);
  const accept = pending?.batch ? l("Confirm all", "اعتمد الكل") : l("Confirm", "اعتمد");
  const cancel = l("Cancel", "إلغاء");
  const approving = !cancelOnly && (!!review || pending?.kind === "review");
  const hint = cancelOnly ? l("Retry Cancel", "أعد الإلغاء") :
    screen && !review
      ? l("Controls · Use 2 · Fill 2 with Ali", "الأزرار · اختر ٢ · عبّي ٢ بقيمة علي")
      : review
        ? l("Say or type “confirm”", "احكِ أو اكتب «اعتمد»")
        : pending?.batch ? l("Say or type “confirm all”", "احكِ أو اكتب «اعتمد الكل»")
        : approving
          ? l("Type “confirm” or correct a field", "احكِ «اعتمد» أو عدّل معلومة")
          : pending
            ? l("Reply with the missing detail", "اكتب المعلومة الناقصة")
            : l("What do you need to do?", "شو بدك تعمل؟");
  const prior = entries.slice(0, -2);
  const last = entries.slice(-2);
  const confirming =
    approving &&
    (pending?.batch ? ["confirm all", "اعتمد الكل", "تأكيد الكل", "اعتمد الجميع"] : screen ? ["confirm", "اعتمد"] : ["confirm", "اعتمد", "تأكيد", "تاكيد"]).includes(text.trim().toLowerCase());
  const pressed = approving && (!text.trim() || confirming);
  const suggested = examples
    .filter((ex) => !/[01١]/u.test(ex) && ex !== l("Pages", "الصفحات") && ex !== l("Screen", "الشاشة"))
    .slice(0, 3);
  const line = (entry: Entry) => (
    <div
      key={entry.id}
      className={cn(
        "whitespace-pre-wrap [overflow-wrap:anywhere]",
        entry.user ? "text-[0.9375rem] text-muted-foreground" : "font-semibold",
      )}
    >
      {entry.user && <span className="me-2 font-bold">{l("You", "إنت")}</span>}
      <bdi dir="auto">{entry.text}</bdi>
    </div>
  );
  function voiceHint() {
    if (speechLanguage === "service") {
      return l("Recordings go to your configured transcription server.", "التسجيلات تُرسل لخادم تحويل الصوت المخصّص للمعرض.");
    }
    if (canCapture && !entries.length) {
      return l("On-device speech · About 274 MB on first use", "التعرّف على جهازك · حوالي ٢٧٤ ميغابايت عند أول استخدام");
    }
    return null;
  }
  const contents = (
    <>
      {screen ? (
        <div className="flex items-center justify-between gap-3">
          <strong className="text-sm">{l("Page controls", "التحكم بالصفحة")}</strong>
          <button
            type="button"
            className="min-h-11 text-sm font-bold text-(--show-accent-text)"
            onClick={() => setAbove((old) => !old)}
          >
            {l("Move", "حرّك")}
          </button>
          <button type="button" className={cn(outlineButton, "px-3 text-sm")} onClick={closePanel}>
            {l("Close", "إغلاق")}
          </button>
        </div>
      ) : (
        <header className="pe-10">
          <DialogTitle className="flex items-center gap-2 text-[1.375rem] font-extrabold leading-snug tracking-normal sm:text-2xl">
            <Sparkles aria-hidden className="size-6 shrink-0 text-(--show-accent-text)" />
            {t("ExpenseAssistantOpen")}
          </DialogTitle>
          <DialogDescription className="mt-1 text-start text-[0.9375rem] leading-relaxed">
            {l(
              "For work at your dealership. You review changes before they’re saved.",
              "لشغل معرضك. بتراجع التغييرات قبل ما تنحفظ.",
            )}
          </DialogDescription>
        </header>
      )}
      {!!prior.length && !screen && (
        <details key={prior.length}>
          <summary className="min-h-11 cursor-pointer py-2 text-[0.9375rem] font-bold text-muted-foreground">
            {l("Earlier messages", "الرسائل السابقة")}
          </summary>
          <div className="space-y-3 border-b pb-4">{prior.map(line)}</div>
        </details>
      )}
      <div
        ref={current}
        className={cn(
          "min-w-0 rounded-[18px] bg-(--show-panel)",
          screen ? "space-y-2 p-2.5 text-sm" : "space-y-3 p-4 sm:rounded-[22px] sm:p-5",
        )}
      >
        <div aria-live="polite" role="log" className="space-y-2 empty:hidden">
          {approving && (
            <p className="text-sm font-bold text-(--show-accent-text)">
              {l("Check before confirming", "راجع قبل ما تعتمد")}
            </p>
          )}
          {(screen ? last.slice(-1) : last).map(line)}
          {busy && <p role="status">{l("Working…", "لحظة…")}</p>}
        </div>
        {!entries.length && (
          <label htmlFor="assistant-message" className="block text-xl font-extrabold">
            {hint}
          </label>
        )}
        <textarea
          id="assistant-message"
          ref={box}
          readOnly={locked}
          dir="auto"
          rows={screen ? 1 : 2}
          enterKeyHint="send"
          className={cn(
            "field-sizing-content block w-full resize-none overflow-hidden rounded-xl border border-input bg-(--show-page) text-base leading-relaxed placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)",
            screen ? "min-h-11 px-3 py-2" : "min-h-16 px-4 py-3",
          )}
          aria-label={hint}
          placeholder={
            entries.length ? hint : l("Type or use keyboard dictation", "اكتب أو استخدم إملاء لوحة المفاتيح")
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!e.repeat) void submit(text);
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="me-auto flex items-center gap-1">
            <button
              type="button"
              className={cn(outlineButton, "gap-2 px-3 disabled:opacity-50", recording && "text-destructive")}
              disabled={busy || transcribing || recorder.state === "starting"}
              onClick={record}
            >
              {recording ? <Square aria-hidden className="size-5" /> : <Mic aria-hidden className="size-5" />}
              {recording ? l("Stop", "إيقاف") : l("Record", "سجّل")}
            </button>
            <select
              aria-label={l("Spoken language", "لغة التسجيل")}
              className="min-h-11 rounded-xl border border-input bg-(--show-page) px-2 text-sm font-semibold"
              disabled={locked}
              value={speechLanguage}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "ar" || value === "en" || value === "service") setSpeechLanguage(value);
              }}
            >
              <option value="ar">العربية</option>
              <option value="en">English</option>
              {allowService && <option value="service">{l("Server transcription", "تحويل عبر الخادم")}</option>}
            </select>
          </div>
          {(pending || review) && (
            <button
              type="button"
              className={cn(outlineButton, "px-4")}
              disabled={locked}
              onClick={() => void submit(cancel)}
            >
              {cancel}
            </button>
          )}
          <button
            type="button"
            className={cn(mainButton, "px-4 disabled:opacity-50")}
            disabled={cancelOnly || locked || !text.trim() || text.trim().length > 1000}
            onClick={() => void submit(text)}
          >
            {pressed ? accept : l("Send", "إرسال")}
            {!pressed && <ArrowUp className="size-5" aria-hidden />}
          </button>
        </div>
        {!screen && !pending && !!text.trim() && (
          <p className="text-sm text-muted-foreground">
            {l("When you send, Claude may process your text for AutoFlow.", "عند الإرسال، قد يعالج Claude نصّ طلبك لأوتوفلو.")}
          </p>
        )}
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {recording
            ? listening
              ? l("Listening on this device…", "عم بسمعك على هالجهاز…")
              : l("Recording · ", "جارٍ التسجيل · ") + formatElapsed(recorder.elapsedSeconds)
            : text.trim().length > 1000
              ? t("ExpenseAssistantTooLong")
              : note ||
                (!cancelOnly && pending?.kind === "review"
                  ? pending.batch
                    ? l("Review every item. Confirm all together or cancel the list.", "راجع كل بند. أكّد القائمة كاملة أو ألغِها.")
                    : l("Check the details. Cancel to start over.", "راجع التفاصيل. لإعادة الطلب، اختار إلغاء.")
                  : voiceHint())}
        </p>
      </div>
      {!pending && !screen && (
        <ChatSuggestions ar={ar} l={l} locked={locked} started={entries.length > 0} allowed={allowed}
          suggested={suggested} submit={submit}
          onExpenseForm={() => void submit(l("Detailed expense form", "نموذج المصروف التفصيلي"))}
          choose={(value) => { setText(value); box.current?.focus(); }} />
      )}
    </>
  );
  return (
    <ChatLayer screen={screen} ar={ar} above={above} box={box} layer={layer} surface={surface}
      returnFocusTo={returnFocusTo} closePanel={closePanel} closeLabel={t("WorkClose")} pageLabel={l("Page controls", "التحكم بالصفحة")}>
      {contents}
    </ChatLayer>
  );
}
