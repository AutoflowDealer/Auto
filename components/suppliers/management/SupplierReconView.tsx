import type { FunctionReturnType } from "convex/server";
import type { Wording } from "@/components/dashboard/showroom/wording";
import type { api } from "@/convex/_generated/api";
import { interpolate } from "@/lib/i18n/interpolate";
import { Money } from "./SupplierStatementMoney";

export type SupplierReconData = FunctionReturnType<typeof api.supplierStatement.paymentsReconciliation>;

const REASON_KEY: Record<NonNullable<SupplierReconData["unavailableReason"]>, string> = {
  OVER_LIMIT: "SuppliersStmtReconReasonOverLimit",
  PENDING_POSTINGS: "SuppliersStmtReconReasonPending",
  NO_CONTROL_ACCOUNT: "SuppliersStmtReconReasonNoAccount",
  INCONSISTENT_REFERENCE: "SuppliersStmtReconReasonInconsistent",
};

function verdictOf(recon: SupplierReconData, t: Wording["t"]): string {
  if (recon.status !== "UNAVAILABLE") return t(recon.isReconciled ? "SuppliersStmtReconOk" : "SuppliersStmtReconDiffers");
  // No reason given reads as the bare "unavailable" line, never as a guessed reason.
  return recon.unavailableReason ? `${t("SuppliersStmtReconUnavailable")}: ${t(REASON_KEY[recon.unavailableReason])}` : t("SuppliersStmtReconUnavailable");
}

/** The payments recorded for this supplier against the books. It says nothing about what is still owed. */
export function SupplierReconView({ recon, said }: Readonly<{ recon: SupplierReconData | undefined; said: Wording }>) {
  const { t } = said;
  if (recon === undefined) return <output className="block text-muted-foreground">{t("SuppliersStmtLoading")}</output>;
  return (
    <div className="space-y-3">
      <output className="block font-bold">{verdictOf(recon, t)}</output>
      {recon.status === "AVAILABLE" && recon.currencies.map((one) => (
        <dl key={one.currency} className="grid gap-x-6 gap-y-2 @min-[520px]:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("SuppliersStmtReconSubledger")}</dt>
            <dd className="font-bold"><Money minor={one.subledgerPaidMinor} currency={one.currency} /></dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("SuppliersStmtReconLedger")}</dt>
            <dd className="font-bold"><Money minor={one.glPaidMinor} currency={one.currency} /></dd>
          </div>
        </dl>
      ))}
      <p className="text-muted-foreground">{t("SuppliersStmtReconCreditNote")}</p>
      {recon.excludedOpeningRows > 0 && (
        <p className="text-muted-foreground">
          {interpolate(t("SuppliersStmtReconOpeningNote"), { count: String(recon.excludedOpeningRows) })}
        </p>
      )}
    </div>
  );
}
