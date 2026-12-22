"use client";

import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RecordTransferDialog, type TransferBalances } from "@/components/accounting/bankAccounts/RecordTransferDialog";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { pageColours } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { showroomLinks } from "./showroom/links";

type Accounts = FunctionReturnType<typeof api.bankAccounts.list>;

/**
 * The dialog is portalled out of <PageFrame>: it carries the page's colours with it, and those of the form's controls.
 * `--show-button` is the same red in both themes, so its text is the app's own text on red.
 * The app's red is too dark to read as text on the dark page, so a warning there takes the page's light accent.
 */
const showroomLook =
  `${pageColours} rounded-[22px] sm:rounded-[22px] dark:[--destructive:var(--show-accent-text)] [--input:var(--show-outline)] [--muted:var(--show-panel)] [--primary-foreground:var(--destructive-foreground)] [--primary:var(--show-button)] [--ring:var(--show-accent-text)]`;

/** Records a transfer without leaving the dashboard. The accounts are asked for once somebody opens it. */
export function DashboardTransfer({ orgId, balances, className }: Readonly<{
  orgId: Id<"organizations">;
  balances: TransferBalances;
  className: string;
}>) {
  const { t } = useLanguage();
  const [asked, setAsked] = useState(false);
  const queries = useMemo((): RequestForQueries =>
    asked ? { accounts: { query: api.bankAccounts.list, args: { orgId } } } : {}, [asked, orgId]);
  // `useQueries` returns a failure where `useQuery` would throw it and take the whole card down.
  const answer: Accounts | Error | undefined = useQueries(queries).accounts;
  const failure = answer instanceof Error ? answer : null;
  useEffect(() => {
    if (failure) reportWidgetError("dashboard-transfer-accounts", failure);
  }, [failure]);

  return (
    <RecordTransferDialog
      orgId={orgId}
      accounts={answer instanceof Error ? null : answer?.filter((account) => account.isActive)}
      balances={balances}
      historyHref={showroomLinks.transfers(orgId)}
      // Convex keeps a failure while anything subscribes to it, so closing lets go of it and opening asks again.
      onOpenChange={(open) => setAsked(open || !failure)}
      className={showroomLook}
      trigger={<button type="button" className={className}>{t("ShowTransfer")}</button>}
    />
  );
}
