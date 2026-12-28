"use client";

/**
 * The supplier's account: what the dealership owes them and what they owe the dealership, as two sides that are
 * never added or subtracted (ADR docs/adr/2026-11-03-supplier-statement-outstanding-query.md, invariants W1 and W7).
 *
 * The server requires the finance and the cost permission (the amounts are a sourced car's cost, SCRUM-886), so
 * nothing about the account is asked for without both.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import type { Id } from "@/convex/_generated/dataModel";
import { msUntilAmmanMidnight } from "@/convex/utils/supplierDueDates";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { SupplierAccount, SupplierAccountRows } from "./SupplierAccount";
import type { StatementRow } from "./SupplierOpenAccounts";
import { SupplierPayDialog } from "./SupplierPayDialog";
import { dayInAmman } from "./supplierMoney";
import { QueryErrorBoundary } from "./shared";

const NOW_REFRESH_MS = 60 * 60 * 1000;

/**
 * The server checks `nowMs` against its own clock (24 h window), and lateness is counted in Amman days: a tab left
 * open takes a new time every hour, and at midnight in Amman.
 */
function useAccountTime(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setNowMs(Date.now());
        schedule();
      }, Math.min(NOW_REFRESH_MS, msUntilAmmanMidnight(Date.now())));
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);
  return nowMs;
}

type Props = Readonly<{
  orgId: Id<"organizations">;
  supplierId: Id<"suppliers">;
  /** The supplier's name, for the window that pays them. */
  name?: string;
  /** Closed rows that follow the account's own, whether or not the account may be seen. */
  children?: ReactNode;
}>;

function Account({ orgId, supplierId, name = "", children }: Props) {
  const said = useLanguage();
  const { hasPermission, isLoading } = usePermissions();
  const allowed = !isLoading && hasPermission(PERMISSIONS.VIEW_FINANCE) && hasPermission(PERMISSIONS.VIEW_COST_PRICE);
  const mayPay = allowed && hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const nowMs = useAccountTime();
  // Above the boundary: a read that fails while someone is paying does not take the window and its note away.
  const [paying, setPaying] = useState<StatementRow | null>(null);
  const scope = { orgId, supplierId, said, nowMs, today: dayInAmman(nowMs) };

  return (
    <div className="space-y-7">
      {allowed && (
        <LoadBoundary failed={said.t("SuppliersStmtLoadError")}>
          <SupplierAccount {...scope} mayPay={mayPay} onPay={setPaying} />
        </LoadBoundary>
      )}
      {!isLoading && !allowed && children && <p role="note" className="text-muted-foreground">{said.t("SupWithheld")}</p>}
      {(allowed || children) && (
        <ClosedRows>
          {/* When the plan cannot be read, the boundary above says so. */}
          {allowed && <QueryErrorBoundary render={() => null}><SupplierAccountRows {...scope} /></QueryErrorBoundary>}
          {children}
        </ClosedRows>
      )}
      {paying && (
        <SupplierPayDialog
          said={said}
          orgId={orgId}
          supplierId={supplierId}
          name={name}
          opened={paying}
          nowMs={nowMs}
          mayPay={mayPay}
          onClose={() => setPaying(null)}
        />
      )}
    </div>
  );
}

export function SupplierStatementSection(props: Props) {
  // Another supplier is a fresh start: no failed read and no half-filled payment follows along.
  return <Account key={`${props.orgId}:${props.supplierId}`} {...props} />;
}
