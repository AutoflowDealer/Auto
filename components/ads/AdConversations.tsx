"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { ChevronDown } from "lucide-react";
import { leadSource } from "@/components/leads/leadDisplay";
import { outlineButton } from "@/components/page-kit/styles";
import { useNow, When } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { conversationHref, type Conversation } from "@/components/social-inbox/conversation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type AdThread = Pick<Conversation, "customerId" | "platform">;

export function OpenAdChat({ orgId, thread }: Readonly<{ orgId: Id<"organizations">; thread?: AdThread | null }>) {
  const { t } = useLanguage();
  if (!thread) return null;
  const href = conversationHref(orgId, { ...thread, kind: "dm", postId: null });
  return <Link href={href} className={outlineButton}>{t("ProspectOpenChat")}</Link>;
}

export function AdConversations({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const now = useNow();
  const threads = useQuery(api.ads.campaignLeadReads.recentAdConversations, { orgId });
  if (!threads?.length) return null;

  return (
    <details className="group/threads border-t pt-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-bold">
        <ChevronDown aria-hidden className="size-4 shrink-0 group-open/threads:rotate-180" />
        {t("AdsRecentConversations")}
      </summary>
      <ul className="divide-y">
        {threads.map((thread) => (
          <li key={thread.platform + thread.customerId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <bdi className="font-semibold">{thread.name || t("UnknownCustomer")}</bdi>
              <p className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
                <bdi>{leadSource(thread.platform === "instagram" ? "Instagram" : "Facebook", locale)}</bdi>
                <When at={thread.at} now={now} />
              </p>
            </div>
            <OpenAdChat orgId={orgId} thread={thread} />
          </li>
        ))}
      </ul>
    </details>
  );
}
