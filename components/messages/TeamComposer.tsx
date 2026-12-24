"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { attachedName, AttachRecordDialog, type AttachKind } from "./AttachRecordDialog";
import type { ChatOutbox } from "./useOutbox";

const TYPING_PAUSE_MS = 3000;

/** Tells the others that this person is writing: once when it starts, once when it stops. */
function useTypingSignal(conversationId: Id<"dmConversations">) {
  const setTyping = useMutation(api.directMessages.setTyping);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopped = useCallback(() => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    // Only a hint to the others: nothing is lost when it does not arrive.
    setTyping({ conversationId, isTyping: false }).catch(console.error);
  }, [conversationId, setTyping]);
  useEffect(() => stopped, [stopped]);
  const typed = () => {
    if (timer.current) clearTimeout(timer.current);
    else setTyping({ conversationId, isTyping: true }).catch(console.error);
    timer.current = setTimeout(stopped, TYPING_PAUSE_MS);
  };
  return { typed, stopped };
}

/** Where a message is written. It stays at the bottom of the window while the chat scrolls behind it. */
export function TeamComposer({ orgId, chatId, kinds, outbox, children }: Readonly<{
  orgId: Id<"organizations">;
  chatId: Id<"dmConversations">;
  kinds: readonly AttachKind[];
  outbox: ChatOutbox;
  /** Who is writing now. */
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const [attaching, setAttaching] = useState(false);
  const writing = useRef<HTMLTextAreaElement>(null);
  const { typed, stopped } = useTypingSignal(chatId);
  const { body, attached } = outbox.draft;
  const chosenName = attached && attachedName(t, kinds, attached);
  function send(event?: FormEvent) {
    event?.preventDefault();
    if (!body.trim()) return;
    stopped();
    outbox.send();
  }
  return (
    <form onSubmit={send} className="sticky -bottom-3 z-10 border-t bg-(--show-page) pb-3 pt-3 md:-bottom-8">
      <p role="status" className="min-h-6 text-sm text-muted-foreground">
        {children}
      </p>
      {chosenName && (
        <p className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-(--show-panel) ps-3.5 [overflow-wrap:anywhere]">
          <bdi className="font-bold">{chosenName}</bdi>
          <button
            type="button"
            aria-label={interpolate(t("WorkRemoveChoice"), { name: chosenName })}
            onClick={() => {
              outbox.write({ attached: null });
              writing.current?.focus();
            }}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
          >
            <X aria-hidden className="size-[18px]" />
          </button>
        </p>
      )}
      <div className="flex items-end gap-2.5">
        <textarea
          ref={writing}
          aria-label={t("TalkWrite")}
          placeholder={t("TalkWrite")}
          dir="auto"
          rows={1}
          enterKeyHint="send"
          value={body}
          onChange={(event) => {
            outbox.write({ body: event.target.value });
            typed();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
          className="field-sizing-content min-h-11 min-w-0 flex-1 resize-none overflow-hidden rounded-[22px] border border-input bg-(--show-page) px-[18px] py-2 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        />
        <button type="submit" disabled={!body.trim()} className={cn(mainButton, "shrink-0 disabled:opacity-50")}>
          {t("TalkSend")}
        </button>
      </div>
      {kinds.length > 0 && !attached && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setAttaching(true)}
          className="mt-1 min-h-11 text-start text-[0.9375rem] font-bold underline decoration-(--show-pill) underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        >
          {t("TalkAttach")}
        </button>
      )}
      {attaching && (
        <AttachRecordDialog
          orgId={orgId}
          kinds={kinds}
          onChoose={(chosen) => {
            outbox.write({ attached: chosen });
            setAttaching(false);
          }}
          onClose={() => setAttaching(false)}
          returnTo={writing}
        />
      )}
    </form>
  );
}
