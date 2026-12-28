"use client";
import Link from "next/link";
import { useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { accountingHref } from "../accountingParts";
import { LoadingAccountingState } from "../AccountingTabShared";
import { ReconciliationPanel } from "./ReconciliationPanel";

function Match({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const { hasPermission, isLoading } = usePermissions();
  /** The one account that statements are matched on. */
  const chosen = useQuery(api.bankAccounts.getBookBalance, { orgId });
  if (chosen === undefined) return <LoadingAccountingState label={t("Loading")} />;
  if (!chosen?.bankAccountId || !chosen.currency)
    return (
      <div className="space-y-2 p-6">
        <p className="font-semibold">{t("CashPageNoTarget")}</p>
        <Link prefetch={false} href={accountingHref(orgId, "cash")} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
          {t("CashPageChooseTarget")}
        </Link>
      </div>
    );
  return (
    <div className="space-y-4 p-6">
      <p className="text-lg font-extrabold"><bdi>{chosen.name}</bdi></p>
      <ReconciliationPanel
        orgId={orgId}
        bankAccountId={chosen.bankAccountId}
        currency={chosen.currency}
        canManageFinance={!isLoading && hasPermission(PERMISSIONS.MANAGE_FINANCE)}
      />
    </div>
  );
}

/** Matching a bank statement with our own movements, on a page of its own (SCRUM-1207). */
export function MatchTab() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Match key={activeOrgId} orgId={activeOrgId} /> : null;
}
