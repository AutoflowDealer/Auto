"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { counted } from "@/components/dashboard/showroom/wording";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageHead } from "@/components/page-kit/PageFrame";
import { CalmLine } from "@/components/page-kit/StatusPanel";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { AccountsCheck, DisconnectedNotes, type Accounts } from "./AccountsCheck";
import { conversationId, conversationIn, type Platform } from "./conversation";
import { ConversationPane, type Summary } from "./ConversationPane";
import { EVERYTHING, type ListChoices } from "./listTools";
import { PlatformNumbers } from "./PlatformNumbers";
import { SocialResyncMenu } from "./SocialResyncMenu";
import { ThreadPane, type Can } from "./ThreadPane";
import { useReplies } from "./useReplies";
import { useSocialResync } from "./useSocialResync";

/** On a phone, the way back to the list. It stays under the top bar in a long conversation. */
function BackLink({ orgId }: { orgId: string }) {
  const { t } = useLanguage();
  return (
    <div className="sticky top-(--soc-top) z-10 bg-(--show-page) @min-[860px]:hidden">
      <Link
        href={`/${orgId}/social-inbox`}
        scroll={false}
        className="inline-flex min-h-11 items-center gap-2 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
      >
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {t("SocBack")}
      </Link>
    </div>
  );
}

/**
 * The social inbox of one dealership: who waits for a reply, every conversation, and the one that is
 * open. Everything typed lives here, above the parts that load, so no failed read takes it away.
 */
export function SocialDesk({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission } = usePermissions();
  const open = conversationIn(useSearchParams());
  const openId = open && conversationId(open);
  const replies = useReplies(orgId, openId);
  const resync = useSocialResync(orgId, t);
  const [choices, setChoices] = useState<ListChoices>(EVERYTHING);
  const [accounts, setAccounts] = useState<Accounts>(null);
  const [summary, setSummary] = useState<Summary>(null);
  const { accountsSeen } = replies;
  const onAccounts = useCallback(
    (answer: Accounts) => {
      setAccounts(answer);
      accountsSeen(answer);
    },
    [accountsSeen],
  );

  const can: Can = {
    reply: hasPermission(PERMISSIONS.EDIT_LEADS),
    addLead: hasPermission(PERMISSIONS.CREATE_LEADS),
    chooseCar: hasPermission(PERMISSIONS.APPROVE_REQUESTS),
    settings: hasPermission(PERMISSIONS.VIEW_SETTINGS),
  };
  const used: Platform[] = [...(summary?.onInstagram ? ["instagram" as const] : []), ...(summary?.onFacebook ? ["facebook" as const] : [])];
  // On a phone an open conversation has the page to itself.
  const besideOnly = open ? "hidden @min-[860px]:block" : undefined;
  const nobodyWrote = Boolean(summary?.empty) && !open;
  return (
    <>
      <div className={cn("space-y-5", besideOnly)}>
        <PageHead
          title={t("SocialInbox")}
          note={summary?.waiting ? `${counted({ t, locale }, summary.exact ? "SocWaiting" : "SocWaitingMin", summary.waiting)}.` : undefined}
          action={
            <div className="flex flex-wrap items-center gap-2.5 empty:hidden">
              {!open && can.reply && summary?.nextHref && (
                <Link href={summary.nextHref} scroll={false} className={mainButton}>
                  {t("SocAnswerNext")}
                </Link>
              )}
              <SocialResyncMenu q={{ t, resync, isManager: can.chooseCar }} />
            </div>
          }
        />
        {summary?.allAnswered && <CalmLine>{t("SocAllAnswered")}</CalmLine>}
        {can.settings && <AccountsCheck orgId={orgId} onAnswer={onAccounts} />}
        <DisconnectedNotes orgId={orgId} accounts={accounts} used={used} />
      </div>
      <div
        className={cn(
          "grid items-start gap-x-7 gap-y-5",
          open ? "@min-[860px]:mt-6" : "mt-6",
          !nobodyWrote && "@min-[860px]:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]",
        )}
      >
        <div className={cn("min-w-0", besideOnly)}>
          <LoadBoundary failed={t("SocListFailed")}>
            <ConversationPane
              orgId={orgId}
              openId={openId}
              choices={choices}
              onChoices={setChoices}
              accounts={accounts}
              replies={replies}
              onSummary={setSummary}
            />
          </LoadBoundary>
        </div>
        {open ? (
          // Cancels <main>'s padding for what stays under the top bar.
          <div className="min-w-0 [--soc-top:-0.75rem] sm:[--soc-top:-1rem] md:[--soc-top:-1.5rem] lg:[--soc-top:-2rem]">
            <BackLink orgId={orgId} />
            <LoadBoundary key={openId} failed={t("SocThreadFailed")}>
              <ThreadPane orgId={orgId} conversation={open} can={can} accounts={accounts} replies={replies} />
            </LoadBoundary>
          </div>
        ) : (
          summary &&
          !nobodyWrote && (
            <p className="hidden py-16 text-center text-muted-foreground @min-[860px]:block">{t("SocPick")}</p>
          )
        )}
      </div>
      <div className={besideOnly}>
        <PlatformNumbers orgId={orgId} />
      </div>
    </>
  );
}
