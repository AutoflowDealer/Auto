"use client";

import { useState } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionCard } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";

export function ReviewAccessLoadError({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
      <p>{t("AiAdminShadowAccessLoadFailed")}</p>
      <Button size="sm" variant="outline" onClick={onRetry}>{t("QueueRetry")}</Button>
    </div>
  );
}

function AccessForm({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const { results, status, loadMore } = usePaginatedQuery(api.aiAdmin.listLeadReviewMembers, { orgId }, { initialNumItems: 20 });
  const [selected, setSelected] = useState<Id<"users"> | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const start = useMutation(api.adminImpersonation.startImpersonation);

  async function requestAccess() {
    if (pending || !selected || !reason.trim() || !results.some(({ userId }) => userId === selected)) return;
    setPending(true);
    try {
      await start({ orgId, targetUserId: selected, reason });
    } catch (error: unknown) {
      toast.error(getCodedErrorMessage(error, t) ?? t("AiAdminShadowAccessFailed"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
      event.preventDefault();
      void requestAccess();
    }}>
      <label className="grid min-w-0 gap-1">
        {t("AiAdminShadowAccessMember")}
        <select className="h-9 max-w-full rounded-md border border-input bg-background px-2" value={selected ?? ""}
          onChange={(event) => setSelected(results.find(({ userId }) => userId === event.target.value)?.userId ?? null)}>
          <option value="">{t(status === "LoadingFirstPage" ? "Loading" : "AiAdminShadowAccessChoose")}</option>
          {results.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}
        </select>
      </label>
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <Button type="button" variant="outline" disabled={status === "LoadingMore"} onClick={() => loadMore(20)}>
          {t("LoadMore")}
        </Button>
      )}
      <label className="grid min-w-0 flex-1 gap-1">
        {t("AiAdminShadowAccessReason")}
        <Input value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
      </label>
      <Button type="submit" disabled={pending || !selected || !reason.trim()}>{t("AiAdminShadowAccessStart")}</Button>
    </form>
  );
}

export function LeadReviewAccess({ orgId, active, loading, onEnded }: Readonly<{
  orgId: Id<"organizations">;
  active: boolean;
  loading: boolean;
  onEnded: () => void;
}>) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const end = useMutation(api.adminImpersonation.endImpersonation);
  const [pending, setPending] = useState(false);

  async function endAccess() {
    setPending(true);
    try {
      await end();
      onEnded();
      setOpen(false);
    } catch (error: unknown) {
      toast.error(getCodedErrorMessage(error, t) ?? t("AiAdminShadowAccessFailed"));
    } finally {
      setPending(false);
    }
  }

  if (loading) return <p role="status" className="text-sm text-muted-foreground">{t("Loading")}</p>;

  return (
    <SectionCard bodyClassName="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground">{t(active ? "AiAdminShadowAccessActive" : "AiAdminShadowMessageNote")}</p>
        {active ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => void endAccess()}>{t("AiAdminShadowAccessEnd")}</Button>
        ) : (
          <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{t("AiAdminShadowAccessStart")}</Button>
        )}
      </div>
      {open && !active && (
        <>
          <p className="text-muted-foreground">{t("AiAdminShadowAccessScope")}</p>
          <MoneySurfaceErrorBoundary key={`${orgId}:${attempt}`} fallback={
            <ReviewAccessLoadError onRetry={() => setAttempt((previous) => previous + 1)} />
          }>
            <AccessForm orgId={orgId} />
          </MoneySurfaceErrorBoundary>
        </>
      )}
    </SectionCard>
  );
}
