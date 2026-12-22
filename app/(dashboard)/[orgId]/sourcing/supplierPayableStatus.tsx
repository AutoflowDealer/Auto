import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { type Doc } from "@/convex/_generated/dataModel";
import { settlementView } from "@/convex/utils/supplierSettlement";
import { type TranslationKey } from "@/lib/i18n/dictionaries";

type Payable = Doc<"vehicleSupplierPayables">;

/** SCRUM-779: one entry per stored status, so a status added to the schema fails typecheck here. */
const PAYABLE_STATUS_BADGES: Record<Payable["status"], { labelKey: TranslationKey; icon: typeof Clock; className: string }> = {
  PENDING: { labelKey: "Pending", icon: Clock, className: "text-orange-600 border-orange-400" },
  NOT_YET_DUE: { labelKey: "SupplierPayableNotYetDue", icon: Clock, className: "text-orange-600 border-orange-400" },
  DUE_ON_SALE: { labelKey: "SupplierPayableDueOnSale", icon: Clock, className: "text-orange-600 border-orange-400" },
  PARTIALLY_PAID: { labelKey: "CollectionLabel_PARTIALLY_PAID", icon: Clock, className: "text-orange-600 border-orange-400" },
  PAID: { labelKey: "Paid", icon: CheckCircle2, className: "text-green-600 border-green-400" },
  DISPUTED: { labelKey: "SuppliersStmtDisputed", icon: Clock, className: "text-orange-600 border-orange-400" },
  CANCELLED: { labelKey: "Cancelled", icon: XCircle, className: "text-slate-600 border-slate-300" },
};

export function PayableStatusBadge({ status, t }: Readonly<{ status: Payable["status"]; t: (key: TranslationKey) => string }>) {
  const { labelKey, icon: Icon, className } = PAYABLE_STATUS_BADGES[status];
  return (
    <Badge variant="outline" className={className}>
      <Icon className="h-3 w-3 me-1" />{t(labelKey)}
    </Badge>
  );
}

/** What is still owed: nothing once cancelled, otherwise due minus paid, whatever the status says. */
export function outstandingAmount(payable: Payable): number {
  return payable.status === "CANCELLED" ? 0 : settlementView(payable).remainingAmount;
}
