"use client";
import Link from "next/link";
import { useId, type KeyboardEvent } from "react";
import { Eye, ExternalLink, Lock } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { accountsHref, usePlatformName, type Accounts } from "./AccountsCheck";
import { ReplySuggestion } from "./ReplySuggestion";
import { replyKey, staysClosed, type Replies, type ReplyTarget, type SendFailure } from "./useReplies";

type ClosedWhy = "readOnly" | "off" | "signin" | "window";
const CLOSED_TEXT = {
  readOnly: "SocClosedReadOnly",
  off: "SocClosedOff",
  signin: "SocClosedSignin",
  window: "SocClosedWindow",
} as const satisfies Record<ClosedWhy, string>;

export type ReplyBoxProps = Readonly<{
  orgId: Id<"organizations">;
  target: ReplyTarget;
  /** The comment being answered, in the customer's words. */
  comment: { text: string; answered: boolean } | null;
  /** Where to read or answer it on the platform itself. */
  outside: string | null;
  canReply: boolean;
  canSettings: boolean;
  accounts: Accounts;
  replies: Replies;
  onSent: () => void;
}>;

/** Why nothing can be written here, what can be done about it, and any text that was not sent. */
function ClosedBox({ why, props, onTryAgain }: { why: ClosedWhy; props: ReplyBoxProps; onTryAgain?: () => void }) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  const { orgId, target, outside, canSettings, replies } = props;
  const { platform } = target.conversation;
  const kept = replies.of(replyKey(target.conversation, target.eventId)).text;
  const connecting = why === "off" || why === "signin";
  return (
    <section className={cn(panel, "mb-3 mt-4 px-[18px] py-4 [overflow-wrap:anywhere]")}>
      <h3 className="flex items-center gap-2 font-extrabold">
        <Lock aria-hidden className="size-[18px] shrink-0" />
        {t("SocClosedTitle")}
      </h3>
      <p role={onTryAgain ? "alert" : undefined} className="mt-1">
        {interpolate(t(CLOSED_TEXT[why]), { platform: platformName(platform), name: target.name })}
        {connecting && !canSettings && ` ${t("SocAskManager")}`}
      </p>
      {kept.trim() && (
        <div className="mt-3 border-t pt-3">
          <p className="text-[0.9375rem] font-bold">{t("SocKeptText")}</p>
          <p dir="auto" className="whitespace-pre-wrap">{kept}</p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2.5 empty:hidden">
        {connecting && canSettings && (
          <Link href={accountsHref(orgId)} className={mainButton}>
            {t("SocConnectAgain")}
          </Link>
        )}
        {why !== "readOnly" && outside && <OutsideLink href={outside} platform={platform} />}
        {onTryAgain && (
          <button type="button" onClick={onTryAgain} className={outlineButton}>
            {t("SocOpenBox")}
          </button>
        )}
      </div>
    </section>
  );
}

export function OutsideLink({ href, platform }: Readonly<{ href: string; platform: "instagram" | "facebook" }>) {
  const { t } = useLanguage();
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn(outlineButton, "gap-2")}>
      {t(`SocOpenOn_${platform}`)}
      <ExternalLink aria-hidden className="size-4 shrink-0" />
    </a>
  );
}

const FAILURE_TEXT = { gone: "SocGone", refused: "SocRefused", unknown: "SocUnknown" } as const;

function FailureNote({ failure: { kind, coded }, platform }: { failure: SendFailure; platform: string }) {
  const { t } = useLanguage();
  const known = kind === "gone" || kind === "refused" ? kind : "unknown";
  // With no answer it may have been sent, so "it was not sent" is not said then.
  const sure = coded !== null || known !== "unknown";
  return (
    <p role="alert" className="mb-2.5 font-bold text-(--show-accent-text)">
      {sure && `${t("SocNotSent")} `}
      {coded ?? interpolate(t(FAILURE_TEXT[known]), { platform })}
    </p>
  );
}

/** Who sees the reply and from where it goes out, said before anything is typed. */
function WhereItGoes({ id, props }: { id: string; props: ReplyBoxProps }) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  const { platform } = props.target.conversation;
  const account = props.accounts?.[platform].name;
  const isPublic = props.target.eventId !== null;
  const Icon = isPublic ? Eye : Lock;
  return (
    <p id={id} className="mb-2.5 flex items-start gap-2 text-[0.9375rem]">
      <Icon aria-hidden className={cn("mt-1 size-4 shrink-0", isPublic && "text-(--show-amber-text)")} />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <b className={cn(isPublic && "text-(--show-amber-text)")}>
          {isPublic ? t("SocPublic") : interpolate(t("SocPrivate"), { name: props.target.name })}
        </b>{" "}
        {interpolate(t(account ? "SocFromAccount" : "SocFrom"), { platform: platformName(platform), account: account ?? "" })}
      </span>
    </p>
  );
}

/** Where a reply is written, or why it cannot be. */
export function ReplyBox(props: ReplyBoxProps) {
  const { t, isRtl } = useLanguage();
  const whereId = useId();
  const platformName = usePlatformName();
  const { orgId, target, comment, canReply, accounts, replies } = props;
  const { platform } = target.conversation;
  const key = replyKey(target.conversation, target.eventId);
  const { text, sending, failure } = replies.of(key);

  if (!canReply) return <ClosedBox why="readOnly" props={props} />;
  if (accounts?.[platform].connected === false) return <ClosedBox why="off" props={props} />;
  const closed = staysClosed(failure, target.answering);
  if (closed) return <ClosedBox why={closed} props={props} onTryAgain={() => replies.reopen(key)} />;

  async function send() {
    if (await replies.send(target)) props.onSent();
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Shift+Enter is a new line, and an Enter that ends an input method's word is not a send.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  }
  const isPublic = target.eventId !== null;
  const label = t(isPublic ? "SocWritePublic" : "SocWriteReply");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      className="sticky -bottom-3 z-10 mt-4 border-t bg-(--show-page) pb-3 pt-3 md:-bottom-8"
    >
      <WhereItGoes id={whereId} props={props} />
      {comment && (
        <p className="mb-2.5 text-[0.9375rem] [overflow-wrap:anywhere]">
          {interpolate(t("SocAnswering"), { name: target.name })}{" "}
          <bdi className="line-clamp-2 text-muted-foreground">{comment.text || t("SocNoText")}</bdi>
          {comment.answered && <b className="block text-(--show-amber-text)">{t("SocAlreadyAnswered")}</b>}
        </p>
      )}
      {failure && <FailureNote failure={failure} platform={platformName(platform)} />}
      <div className="flex items-end gap-2">
        <textarea
          value={text}
          rows={1}
          // "auto" reads an empty box as left to right and puts the Arabic hint on the wrong side.
          dir={text ? "auto" : isRtl ? "rtl" : "ltr"}
          aria-label={label}
          aria-describedby={whereId}
          placeholder={label}
          onChange={(event) => replies.type(key, event.target.value)}
          onKeyDown={onKeyDown}
          className="field-sizing-content min-h-11 min-w-0 flex-1 resize-none overflow-hidden rounded-[22px] border border-input bg-(--show-page) px-[18px] py-2 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        />
        <button type="submit" disabled={sending || !text.trim()} className={cn(mainButton, "shrink-0 disabled:opacity-50")}>
          {t(sending ? "SocSending" : isPublic ? "SocSendPublic" : "SocSend")}
        </button>
      </div>
      {!isPublic && <ReplySuggestion orgId={orgId} target={target} replies={replies} />}
    </form>
  );
}
