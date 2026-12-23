"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Id } from "@/convex/_generated/dataModel";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS as P } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import type { AttachKind } from "./AttachRecordDialog";
import { ConversationList, ListSkeleton } from "./ConversationList";
import { NewConversationDialog } from "./NewConversationDialog";
import { TeamThread } from "./TeamThread";
import { useOutbox } from "./useOutbox";

type OrgId = Id<"organizations">;

export function MessagesPageClient({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t } = useLanguage();
  const { membership } = usePermissions();
  if (membership) return <Chats orgId={orgId} me={membership.userId} />;
  return (
    <PageFrame className="space-y-5">
      <PageHead title={t("TalkTitle")} note={t("TalkIntro")} />
      {membership === undefined ? <ListSkeleton /> : <p className={cn(panel, "px-[18px] py-[22px] font-bold")}>{t("TalkNotForYou")}</p>}
    </PageFrame>
  );
}

/** The team's chats, and the open one beside them; on a phone one of the two at a time. */
function Chats({ orgId, me }: Readonly<{ orgId: OrgId; me: Id<"users"> }>) {
  const { t } = useLanguage();
  const { hasPermission } = usePermissions();
  const router = useRouter();
  // The open chat is in the address, so "back" on a phone goes to the list and a reload keeps the chat.
  const chatId = useSearchParams().get("chat") as Id<"dmConversations"> | null;
  const [starting, setStarting] = useState<"dm" | "group" | null>(null);
  const outboxOf = useOutbox(orgId, me);

  const canSee = { vehicle: P.VIEW_VEHICLES, customer: P.VIEW_CUSTOMERS, deal: P.VIEW_SALES } as const;
  const kinds = (Object.keys(canSee) as AttachKind[]).filter((kind) => hasPermission(canSee[kind]));
  const besideOnly = "hidden @min-[860px]:block";
  return (
    <PageFrame className="space-y-5">
      <div className={cn(chatId && besideOnly)}>
        <PageHead
          title={t("TalkTitle")}
          note={t("TalkIntro")}
          action={
            <div className="flex flex-wrap gap-2.5">
              {(["dm", "group"] as const).map((mode) => (
                <button key={mode} type="button" aria-haspopup="dialog" onClick={() => setStarting(mode)} className={outlineButton}>
                  {t(mode === "dm" ? "TalkNewChat" : "TalkNewGroup")}
                </button>
              ))}
            </div>
          }
        />
      </div>
      <div className="grid items-start gap-x-7 gap-y-5 @min-[860px]:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
        <div className={cn("min-w-0 @min-[860px]:sticky @min-[860px]:top-6", chatId && besideOnly)}>
          <LoadBoundary failed={t("TalkListFailed")}>
            <ConversationList orgId={orgId} me={me} openId={chatId} />
          </LoadBoundary>
        </div>
        {chatId ? (
          <LoadBoundary key={chatId} failed={t("TalkFailed")}>
            <TeamThread orgId={orgId} chatId={chatId} me={me} kinds={kinds} outbox={outboxOf(chatId)} />
          </LoadBoundary>
        ) : (
          <p className={cn(panel, besideOnly, "px-8 py-24 text-center text-muted-foreground")}>{t("TalkPick")}</p>
        )}
      </div>
      {starting && (
        <NewConversationDialog
          orgId={orgId}
          mode={starting}
          onClose={() => setStarting(null)}
          onConversationCreated={(id) => router.push(`/${orgId}/messages?chat=${id}`)}
        />
      )}
    </PageFrame>
  );
}
