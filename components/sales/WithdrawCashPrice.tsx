"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { getLocalizedErrorMessage } from "@/lib/errors";

export function WithdrawCashPrice({ requestId }: Readonly<{ requestId: Id<"profitApprovalRequests"> }>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const [busy, setBusy] = useState(false);
  const withdraw = useMutation(api.approvals.cancelMyApproval);
  async function cancel() {
    if (!activeOrgId || busy) return;
    setBusy(true);
    try {
      await withdraw({ orgId: activeOrgId, requestId });
      toast.success(t("QuoSaidWithdrawn"));
    } catch (error) {
      toast.error(getLocalizedErrorMessage(error, t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <button className={outlineButton} disabled={busy || !activeOrgId} type="button" onClick={cancel}>
      {t("QuoWithdraw")}
    </button>
  );
}
