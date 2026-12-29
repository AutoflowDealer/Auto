"use client";
import { useLayoutEffect, useRef } from "react";
import { useDealerChat } from "./useDealerChat";
import { useDealerVoice } from "./useDealerVoice";

import { ChatLayer } from "./ChatLayer";
import { ChatSuggestions } from "./ChatSuggestions";

import { ArrowUp, Mic, Paperclip, Square, Sparkles } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";

import { DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

import { formatElapsed } from "./voiceNote";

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

// Keep each date together in a narrow RTL review, including when it follows a Latin currency code.
function ReplyText({ text }: Readonly<{ text: string }>) {
  const parts = [];
  let start = 0;
  for (const match of text.matchAll(/\b\d{4}-\d\d-\d\d\b/gu)) {
    parts.push(text.slice(start, match.index), <span dir="ltr" className="whitespace-nowrap" key={match.index}>{match[0]}</span>);
    start = match.index + match[0].length;
  }
  return <bdi dir="auto">{parts}{text.slice(start)}</bdi>;
}

function ChatSession({ orgId, permissions, owner, voice, onExpenseForm }: Readonly<Props>) {
  const chat = useDealerChat({ orgId, permissions, owner, voice, onExpenseForm });
  const { ar, t, returnFocusTo, text, setText, entries, pending, cancelOnly, screen, review, layer, above, surface, closePanel, busy, current, box, l, allowed, examples, listening } = chat;
  const { note, recorder, canReadFile, transcribing, speechLanguage, setSpeechLanguage, allowService, recording, locked, record, readRecording, submit, movePanel } = useDealerVoice(chat, voice);
  const audioFile = useRef<HTMLInputElement>(null);
  const fileLabel = l("Use saved recording on this device", "استخدام تسجيل محفوظ على هذا الجهاز");
  const recordLabel = recording ? l("Stop", "إيقاف") : l("Record", "سجّل");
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
  const log = useRef<HTMLDivElement>(null);
  const last = entries.at(-1);
  const previous = entries.at(-2);
  const correction = !screen && !pending && last?.editable && previous?.user ? previous.text : null;
  useLayoutEffect(() => {
    const pane = log.current;
    const newest = pane?.lastElementChild;
    if (!last || !pane || pane.contains(document.activeElement) || !(newest instanceof HTMLElement)) return;
    // Start long reviews at item one. Reflow can move that item below the
    // composer. Follow it until the reader scrolls away.
    pane.scrollTop = newest.offsetTop;
    let pinned = pane.scrollTop;
    const sizes = new ResizeObserver(() => {
      if (pane.contains(document.activeElement) || Math.abs(pane.scrollTop - pinned) > 1) return;
      pane.scrollTop = newest.offsetTop;
      pinned = pane.scrollTop;
    });
    sizes.observe(pane);
    sizes.observe(newest);
    return () => sizes.disconnect();
  }, [last, busy, screen]);
  const confirming =
    approving &&
    (pending?.batch ? ["confirm all", "اعتمد الكل", "تأكيد الكل", "اعتمد الجميع"] : screen ? ["confirm", "اعتمد"] : ["confirm", "اعتمد", "تأكيد", "تاكيد"]).includes(text.trim().toLowerCase());
  const pressed = approving && (!text.trim() || confirming);
  const suggested = examples
    .filter((ex) => !/[\p{Nd}?؟]/u.test(ex) && ex !== l("Pages", "الصفحات") && ex !== l("Screen", "الشاشة"))
    .slice(0, 3);
  const replyBackground = screen ? "bg-(--show-page)" : "bg-(--show-panel)";
  const line = (entry: (typeof entries)[number]) => (
    <div
      key={entry.id}
      className={cn(
        "w-fit max-w-full whitespace-pre-wrap rounded-2xl px-3 py-2 text-[0.9375rem] [overflow-wrap:anywhere]",
        entry.user ? "ms-auto rounded-ee-sm bg-(--show-button) text-white" : cn("me-auto rounded-es-sm", replyBackground),
      )}
    >
      <span className="sr-only">{entry.user ? l("You", "إنت") : t("ExpenseAssistantOpen")} </span>
      {entry.user ? <bdi dir="auto">{entry.text}</bdi> : <ReplyText text={entry.text} />}
      {entry === last && correction && (
        <div className="mt-2 space-y-2 border-t pt-2">
          {allowed("create:expenses") && /\b(?:paid|expenses?|spent|fuel)\b|مصروف|مصاريف|دفعت|صرف|بنزين/iu.test(correction) ? (
            <p className="text-sm text-muted-foreground">
              {l("Use digits for each amount. Say what each expense was for and how you paid, or mark it as pending.",
                "اكتب المبالغ بالأرقام. لكل مصروف، احكي على شو صرفت وكيف دفعت، أو حدّد إنه معلّق.")}
            </p>
          ) : !entry.text.includes("\n") && (
            <p className="text-sm text-muted-foreground">
              {l("Want to rephrase that? You can also try", "بدّك تصيغها بطريقة ثانية؟ ممكن كمان تجرّب")} «{suggested[0]}»
            </p>
          )}
          <button type="button" className={cn(outlineButton, "px-3 text-sm")} disabled={locked || !!text}
            onClick={() => { setText(correction); box.current?.focus(); }}>
            {l("Edit message", "عدّل الرسالة")}
          </button>
        </div>
      )}
    </div>
  );
  function voiceHint() {
    if (speechLanguage === "service") {
      return l("Recordings go to your configured transcription server.", "التسجيلات تُرسل لخادم تحويل الصوت المخصّص للمعرض.");
    }
    if (canReadFile && !entries.length) {
      return l("On-device speech · About 784 MB after sign-in", "الإملاء على جهازك · حوالي ٧٨٤ ميغابايت بعد تسجيل الدخول");
    }
    return null;
  }
  const shortcuts = (
    <ChatSuggestions ar={ar} l={l} locked={locked} started={entries.length > 0} allowed={allowed}
      suggested={suggested} submit={submit}
      onExpenseForm={() => void submit(l("Detailed expense form", "نموذج المصروف التفصيلي"))}
      choose={(value) => { setText(value); box.current?.focus(); }} />
  );
  const contents = (
    <>
      {screen ? (
        <div className="flex items-center justify-between gap-3">
          <strong className="text-sm">{l("Page controls", "التحكم بالصفحة")}</strong>
          <button
            type="button"
            className="min-h-11 text-sm font-bold text-(--show-accent-text)"
            disabled={locked}
            onClick={movePanel}
          >
            {l("Move", "حرّك")}
          </button>
          <button type="button" className={cn(outlineButton, "px-3 text-sm")} onClick={closePanel}>
            {l("Close", "إغلاق")}
          </button>
        </div>
      ) : (
        <header className="shrink-0 bg-(--show-button) px-4 py-3 pe-12 text-white">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold leading-snug tracking-normal">
            <Sparkles aria-hidden className="size-5 shrink-0" />
            {t("ExpenseAssistantOpen")}
          </DialogTitle>
          <DialogDescription className="mt-1 text-start text-xs text-white">
            {l(
              "Review changes before saving.",
              "بتراجع التغييرات قبل ما تنحفظ.",
            )}
          </DialogDescription>
        </header>
      )}
      <div
        ref={current}
        className={cn(
          "min-w-0",
          screen ? "space-y-2 rounded-[18px] bg-(--show-panel) p-2.5 text-sm" : "flex min-h-0 flex-1 flex-col gap-2 px-3 py-3",
        )}
      >
        <div ref={log} aria-live="polite" role="log" tabIndex={entries.length ? 0 : undefined} aria-label={l("Conversation", "المحادثة")}
          className={cn("relative space-y-3 overflow-y-auto overscroll-contain pe-1 [overflow-anchor:none]",
            screen ? "max-h-[42dvh] empty:hidden" : "min-h-32 flex-1 py-1")}>
          {!screen && !entries.length && (
            <div className="flex min-h-full flex-col justify-end gap-3">
              <p className="me-5 w-fit rounded-2xl rounded-es-sm bg-(--show-panel) px-4 py-3">
                {l("Hi! How can I help at your dealership today?", "أهلًا! شو بدّك أساعدك فيه بالمعرض اليوم؟")}
              </p>
              {shortcuts}
            </div>
          )}
          {(screen ? entries.slice(-1) : entries).map(line)}
          {busy && <p role="status">{l("Working…", "لحظة…")}</p>}
        </div>
        {approving && (
          <p className="text-sm font-bold text-(--show-accent-text)">
            {l("Check the latest reply before confirming", "راجع آخر رد قبل ما تعتمد")}
          </p>
        )}
        {!pending && !screen && entries.length > 0 && shortcuts}
        <div className="flex shrink-0 items-end gap-1 rounded-2xl border border-input bg-(--show-page) p-1 focus-within:outline-2 focus-within:outline-(--show-accent-text)">
          <textarea
            id="assistant-message"
            ref={box}
            readOnly={locked}
            dir={text ? "auto" : undefined}
            rows={1}
            enterKeyHint="send"
            className="field-sizing-content block max-h-28 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2 text-base leading-relaxed outline-none placeholder:text-muted-foreground"
            aria-label={hint}
            placeholder={
              entries.length ? hint : l("Type or record a message…", "اكتب أو سجّل رسالة…")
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
          {canReadFile && speechLanguage !== "service" && (
            <>
              <input
                hidden
                type="file"
                id="assistant-audio-file"
                ref={audioFile}
                accept="audio/*,.m4a"
                disabled={locked}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) readRecording(file);
                }}
              />
              <button
                type="button"
                className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-(--show-pill)"
                title={fileLabel}
                aria-label={fileLabel}
                aria-controls="assistant-audio-file"
                disabled={locked}
                onClick={() => audioFile.current?.click()}
              >
                <Paperclip aria-hidden className="size-5" />
              </button>
            </>
          )}
          <button
            type="button"
            title={recordLabel}
            aria-label={recordLabel}
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-current disabled:opacity-50",
              recording ? "bg-destructive/10 text-destructive" : "bg-(--show-panel) text-(--show-accent-text) hover:bg-(--show-pill)",
            )}
            disabled={busy || transcribing || recorder.state === "starting"}
            onClick={record}
          >
            {recording ? <Square aria-hidden className="size-5 fill-current" /> : <Mic aria-hidden className="size-5" />}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <div className="me-auto flex min-w-0 flex-wrap items-center gap-1">
            <select
              aria-label={l("Spoken language", "لغة التسجيل")}
              className="min-h-11 max-w-32 rounded-xl border border-input bg-(--show-page) px-1 text-sm font-semibold"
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
          <p className="text-xs text-muted-foreground">
            {l("When you send, Claude may process your text for AutoFlow.", "عند الإرسال، قد يعالج Claude نصّ طلبك لأوتوفلو.")}
          </p>
        )}
        <output className="block text-xs text-muted-foreground empty:hidden">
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
        </output>
      </div>
    </>
  );
  return (
    <ChatLayer screen={screen} ar={ar} above={above} box={box} layer={layer} surface={surface}
      returnFocusTo={returnFocusTo} closePanel={closePanel} closeLabel={t("WorkClose")} pageLabel={l("Page controls", "التحكم بالصفحة")}>
      {contents}
    </ChatLayer>
  );
}
