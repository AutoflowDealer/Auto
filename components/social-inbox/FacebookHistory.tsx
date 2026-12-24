"use client";
import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { counted } from "@/components/dashboard/showroom/wording";
import { useLanguage } from "@/components/providers/LanguageProvider";

type Outcome = { failed: true } | { brought: number } | null;

/**
 * Brings the older messages of a private Facebook conversation, which Facebook keeps and does not
 * send by itself. An empty conversation is brought once on opening; after that, on request.
 */
export function FacebookHistory({ orgId, customerId, empty }: Readonly<{
  orgId: Id<"organizations">;
  customerId: Id<"customers">;
  empty: boolean;
}>) {
  const { t, locale } = useLanguage();
  const fetchHistory = useAction(api.facebookEngagement.fetchFbConversationHistory);
  const [bringing, setBringing] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const asked = useRef(false);

  async function bring(byHand: boolean) {
    asked.current = true;
    setBringing(true);
    setOutcome(null);
    try {
      const { synced } = await fetchHistory({ orgId, customerId });
      if (byHand) setOutcome({ brought: synced });
    } catch (error) {
      console.error("Facebook history failed", error);
      setOutcome({ failed: true });
    } finally {
      setBringing(false);
    }
  }
  const bringOnce = useRef(bring);
  useEffect(() => {
    bringOnce.current = bring;
  });
  useEffect(() => {
    if (empty && !asked.current) void bringOnce.current(false);
  }, [empty]);

  return (
    <div className="flex flex-wrap items-center gap-x-4 text-[0.9375rem]">
      <button
        type="button"
        disabled={bringing}
        onClick={() => void bring(true)}
        className="min-h-11 rounded-lg font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) disabled:opacity-50"
      >
        {t("SocHistoryFetch")}
      </button>
      <p role="status" className="text-muted-foreground">
        {bringing && t("SocHistoryLoading")}
        {outcome && ("failed" in outcome ? t("SocHistoryFailed") : counted({ t, locale }, "SocHistoryDone", outcome.brought))}
      </p>
    </div>
  );
}
