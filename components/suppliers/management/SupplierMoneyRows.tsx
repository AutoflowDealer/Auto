import { useQuery } from "convex/react";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { SupplierAttentionSection } from "./SupplierAttentionSection";
import { SupplierReconView } from "./SupplierReconView";
import { SupplierSettledView } from "./SupplierSettledView";

type Scope = Readonly<{ orgId: Id<"organizations">; supplierId: Id<"suppliers">; said: Wording }>;

function PaidBefore({ orgId, supplierId, said, today }: Scope & Readonly<{ today: string }>) {
  const settled = useQuery(api.supplierStatement.settled, { orgId, supplierId });
  return <SupplierSettledView settled={settled} said={said} today={today} />;
}

function Books({ orgId, supplierId, said }: Scope) {
  const recon = useQuery(api.supplierStatement.paymentsReconciliation, { orgId, supplierId });
  return <SupplierReconView recon={recon} said={said} />;
}

/** What the account holds besides the open amounts. Each part is read when its row is opened. */
export function SupplierMoneyRows({ nowMs, today, ...scope }: Scope & Readonly<{ nowMs: number; today: string }>) {
  const { orgId, supplierId, said: { t } } = scope;
  const failed = t("SuppliersStmtLoadError");
  return (
    <>
      <ClosedRow title={t("SupReminders")} summary={t("SupRemindersShort")}>
        <SupplierAttentionSection orgId={orgId} supplierId={supplierId} enabled nowMs={nowMs} />
      </ClosedRow>
      <ClosedRow title={t("SupPaid")} summary={t("SupPaidShort")}>
        <LoadBoundary failed={failed}><PaidBefore {...scope} today={today} /></LoadBoundary>
        <p role="note" className="text-muted-foreground">{t("SupNoCorrecting")}</p>
      </ClosedRow>
      <ClosedRow title={t("SupBooks")} summary={t("SupBooksShort")}>
        <LoadBoundary failed={failed}><Books {...scope} /></LoadBoundary>
      </ClosedRow>
    </>
  );
}
