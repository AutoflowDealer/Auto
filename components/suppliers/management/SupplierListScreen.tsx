"use client";

/**
 * Suppliers: whom the dealership pays now, then every supplier with what is owed each way.
 *
 * The money needs the cost permission as well as the finance one, and the server checks both. A person without
 * them gets the names and one line that says who holds the accounts (`useSupplierBalances`).
 */
import { useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { SupplierBook, type BookFilter } from "./SupplierBook";
import { SupplierCreateDialog } from "./SupplierCreateDialog";
import { SupplierLead } from "./SupplierLead";
import { useSupplierBalances } from "./useSupplierBalances";

export function SupplierListScreen({ orgId, startOn = "ACTIVE" }: Readonly<{
  orgId: Id<"organizations">;
  /** The filter that is on when the page opens. */
  startOn?: BookFilter;
}>) {
  const said = useLanguage();
  const { t } = said;
  const { hasPermission, isLoading } = usePermissions();
  const canManage = !isLoading && hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const balances = useSupplierBalances(orgId);
  const [creating, setCreating] = useState(false);
  const add = canManage ? () => setCreating(true) : undefined;

  return (
    <PageFrame>
      <div className="space-y-7">
        <PageHead
          title={t("Suppliers")}
          note={t(balances.state === "withheld" ? "SupNoteNames" : "SupNote")}
          action={add && <button type="button" onClick={add} className={mainButton}>{t("SuppliersAdd")}</button>}
        />
        <SupplierLead said={said} orgId={orgId} balances={balances} />
        <SupplierBook said={said} orgId={orgId} balances={balances} startOn={startOn} onAdd={add} />
        {!isLoading && !canManage && <p role="note" className="text-muted-foreground">{t("SuppliersReadOnlyNote")}</p>}
        {balances.state === "open" && (
          <ClosedRows>
            <ClosedRow title={t("SupWhen")}>
              <p>{t("SupWhenLeft")}</p>
              <p>{t("SupWhenCredit")}</p>
              <p>{t("SuppliersStmtScopeNote")}</p>
            </ClosedRow>
          </ClosedRows>
        )}
      </div>
      {canManage && <SupplierCreateDialog orgId={orgId} open={creating} onOpenChange={setCreating} />}
    </PageFrame>
  );
}
