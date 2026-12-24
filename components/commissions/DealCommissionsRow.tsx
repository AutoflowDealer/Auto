"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { Row, rowList, rowWarning, sectionNote } from "@/components/applications/cockpit/SectionRows";
import { cn } from "@/lib/utils";

type Translate = (key: string) => string;

/**
 * One compact row on the deal's money card: the deal's employee commissions as a
 * single total that expands into its lines, and the net profit after them.
 *
 * Registration lives on the Commissions page; this only reads. It is hidden for
 * a caller who cannot view commissions, because the figures are employees' pay.
 *
 * `profitMinor` is the final server management net, already after commissions.
 * Read it unchanged; subtracting this row's total again would charge pay twice.
 */
export function DealCommissionsRow(props: RowProps) {
  // SCRUM-1199: a failed read stays inside this row; the rest of the deal page works on.
  return (
    <MoneySurfaceErrorBoundary key={`${props.orgId}:${props.saleId}`}
      fallback={<p role="alert" className={rowWarning}>{props.t("DealCommissionsLoadFailed")}</p>}>
      <DealCommissionsRead {...props} />
    </MoneySurfaceErrorBoundary>
  );
}

type RowProps = Readonly<{
  orgId: Id<"organizations"> | undefined;
  saleId: Id<"sales"> | null | undefined;
  profitMinor: number | null;
  money: (minor: number) => string;
  t: Translate;
}>;

function DealCommissionsRead({ orgId, saleId, profitMinor, money, t }: RowProps) {
  const { hasPermission, isLoading } = usePermissions();
  const canView = !isLoading && hasPermission(PERMISSIONS.VIEW_COMMISSIONS);
  const view = useQuery(
    api.dealCommissions.forSale,
    canView && orgId && saleId ? { orgId, saleId } : "skip"
  );
  const [open, setOpen] = useState(false);

  if (!canView || !orgId || !saleId) return null;
  if (view === undefined) {
    return <p className={sectionNote}>{t("DealCommissionsLoading")}</p>;
  }

  // An undecided salesperson commission is UNKNOWN, so no net figure (never a net that treats it as zero).
  const net = view.salePending || view.totalMinor === null ? null : profitMinor;
  const rows: Array<{ key: string; label: string; who: string; amountMinor: number | null; note?: string | null }> = view.lineEvidence === "UNAVAILABLE" ? [] : [
    {
      key: "salesperson",
      label: t("DealCommissionSalespersonLine"),
      who: view.salesperson.employeeName,
      amountMinor: view.salesperson.amountMinor,
    },
    ...view.lines.map((line) => ({
      key: line.id,
      label: t(`DealCommissionKind${line.kind}`),
      who: line.employeeName,
      amountMinor: line.amountMinor,
      note: line.note,
    })),
  ];

  return (
    <div className={rowList} data-testid="deal-commissions-row">
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-5 border-b border-dashed py-2 text-start"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{t("DealCommissionsTotal")}</span>
        <span className="flex items-center gap-2 font-bold tabular-nums">
          {view.totalMinor === null ? "—" : money(view.totalMinor)}
          {open ? <ChevronUp className="size-[18px]" aria-label={t("DealCommissionsHide")} /> : <ChevronDown className="size-[18px]" aria-label={t("DealCommissionsShow")} />}
        </span>
      </button>

      {view.salePending && <p className={cn("py-2", rowWarning)}>{t("DealCommissionsPendingSale")}</p>}
      {view.totalMinor === null && <p className={cn("py-2", rowWarning)}>{t("DealCommissionsUnreadable")}</p>}

      {open && (
        <div className="space-y-2 border-b border-dashed pb-3 ps-4">
          <dl>
            {rows.map((row) => (
              <Row key={row.key} label={row.label} note={`${row.who}${row.note ? ` · ${row.note}` : ""}`}>
                <span className="tabular-nums">{row.amountMinor === null ? "—" : money(row.amountMinor)}</span>
              </Row>
            ))}
          </dl>
          <p className={sectionNote}>{t("DealCommissionsRegisteredNote")}</p>
          <Link href={`/${orgId}/commissions`} className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">
            {t("DealCommissionsOpenPage")}
          </Link>
        </div>
      )}

      {view.saleStatus !== "CANCELLED" && (
        <dl>
          <Row label={t("DealCommissionsNetAfter")}>
            {net === null ? (
              view.salePending ? t("DealCommissionsNetPending") : t("DealCommissionsNetUnavailable")
            ) : (
              <span className={cn("tabular-nums", net < 0 && "text-profit-negative")}>{money(net)}</span>
            )}
          </Row>
        </dl>
      )}
    </div>
  );
}
