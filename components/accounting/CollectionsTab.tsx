"use client";

import { useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { formatCollectionDate as formatDate } from "@/lib/collectionDateFormat";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  CalendarDays,
  FileCheck2,
  HandCoins,
  Landmark,
  List,
  Plus,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { dateInputToUtcMs as dateInputToMs, daysFromTodayDateInput } from "@/lib/dateInput";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useCurrencyFormatter } from "@/hooks/useCurrencyFormatter";
import { usePermissions } from "@/hooks/use-permissions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/sonner";
import { ClearChequeBankDialog } from "./ClearChequeBankDialog";
import { ChequeRowActions } from "./collections/ChequeRowActions";
import { CashDrawerPanel } from "./collections/CashDrawerPanel";
import { PaymentLinksPanel } from "./collections/PaymentLinksPanel";
import { InstallmentCalendar } from "./collections/InstallmentCalendar";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { collectionActionErrorMessage, formatStoredChequeFace, reviewedChequeRow } from "./collections/collectionActionErrorMessage";
import { RetainedCreditRefundsSection } from "./RetainedCreditRefundsSection";
import { MoneySurfaceErrorBoundary } from "./MoneySurfaceErrorBoundary";
import { isClearedChequeReturnDisabled } from "@/convex/utils/postDeliveryDoorContainment";
import { isLegacyCollectionRefundDisabled } from "@/convex/utils/legacyCollectionRefundContainment";
import { collectionLabel } from "./collections/collectionLabels";
import { PaymentsTable } from "./collections/PaymentsTable";
import { DrawerLine,EmptyRow, IncompleteReportNotice, MethodTotals, Metric, ReportPanel, StatusBadge } from "./collections/collectionParts";
import { reportDatesProblem } from "@/lib/reportRange";
import { ReportDatesAlert } from "./ReportDatesAlert";
import { todayInput, type ChequeRow, type ReceivableRow } from "./collections/collectionShared";
import { ReceivableDialog } from "./collections/ReceivableDialog";
import { PaymentDialog } from "./collections/PaymentDialog";
import { ChequeDialog } from "./collections/ChequeDialog";
import { KeyedApprovalRequestDialog } from "./collections/ApprovalRequestDialog";
import { ReturnChequeDialog } from "./collections/ReturnChequeDialog";
import { ReplaceChequeDialog } from "./collections/ReplaceChequeDialog";
import { ReconciliationDialog } from "./collections/ReconciliationDialog";

/** SCRUM-760: returning a cheque the bank already CLEARED is blocked server-side for the pilot. */
const returnBlockedByPilot = (cheque: { status: string }) => cheque.status === "CLEARED" && isClearedChequeReturnDisabled();

/**
 * SCRUM-760 ruling 11: a refund against a collection receivable is blocked server-side for the pilot
 * (`collections.requestApproval` / `respondToApproval` APPROVED). The screen does not offer the action and
 * says why; the server refusal stays the guarantee. Rejecting a pending refund request stays offered.
 */
const REFUND_BLOCKED_KEY = "ServerError_LEGACY_COLLECTION_REFUND_PILOT_DISABLED" as const;

type ApprovalRow = Doc<"collectionApprovalRequests"> & {
  receivableTitle: string;
  customerName: string;
  requestedByName: string;
};

const weekFromNowInput = daysFromTodayDateInput(7);

export function CollectionsTab({ tab }: { tab?: "cheques" | "cashDrawer" }) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const formatCurrency = useCurrencyFormatter();
  const { hasPermission } = usePermissions();
  const canApprove = hasPermission(PERMISSIONS.APPROVE_REQUESTS);
  const canManage = hasPermission(PERMISSIONS.MANAGE_FINANCE);

  const [receivableStatus, setReceivableStatus] = useState<string>("ALL");
  const [chequeStatus, setChequeStatus] = useState<string>("ALL");
  const [reportDate, setReportDate] = useState(todayInput);
  const [chequeStart, setChequeStart] = useState(todayInput);
  const [chequeEnd, setChequeEnd] = useState(weekFromNowInput);
  const [receivableDialog, setReceivableDialog] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<ReceivableRow | null>(null);
  const [chequeTarget, setChequeTarget] = useState<ReceivableRow | null>(null);
  const [approvalTarget, setApprovalTarget] = useState<{ receivable: ReceivableRow; type: "REFUND" | "RESCHEDULE" | "CANCEL_RECEIVABLE" } | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<ChequeRow | null>(null);
  const [returnTarget, setReturnTarget] = useState<ChequeRow | null>(null);
  const [clearTarget, setClearTarget] = useState<ChequeRow | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [receivablesView, setReceivablesView] = useState<"list" | "calendar">("list");

  const summary = useQuery(api.collections.summary, activeOrgId ? { orgId: activeOrgId } : "skip");
  const { results: receivables, status: receivableLoadStatus, loadMore: loadMoreReceivables } = usePaginatedQuery(
    api.collections.listReceivables,
    activeOrgId
      ? {
          orgId: activeOrgId,
          status: receivableStatus === "ALL" ? undefined : receivableStatus as ReceivableRow["status"],
        }
      : "skip",
    { initialNumItems: 75 }
  );
  const { results: cheques, status: chequeLoadStatus, loadMore: loadMoreCheques } = usePaginatedQuery(
    api.collections.listCheques,
    activeOrgId
      ? {
          orgId: activeOrgId,
          status: chequeStatus === "ALL" ? undefined : chequeStatus as ChequeRow["status"],
        }
      : "skip",
    { initialNumItems: 75 }
  );
  const { results: payments, status: paymentLoadStatus, loadMore: loadMorePayments } = usePaginatedQuery(
    api.collections.listPayments,
    activeOrgId ? { orgId: activeOrgId } : "skip",
    { initialNumItems: 75 }
  );
  const dayProblem = reportDatesProblem(dateInputToMs(reportDate), dateInputToMs(reportDate)); // SCRUM-1210
  const chequeProblem = reportDatesProblem(dateInputToMs(chequeStart), dateInputToMs(chequeEnd));
  const dailyReport = useQuery(
    api.collections.dailyCollectionList,
    activeOrgId && !dayProblem ? { orgId: activeOrgId, businessDate: dateInputToMs(reportDate) } : "skip"
  );
  const chequeReport = useQuery(
    api.collections.upcomingChequeReport,
    activeOrgId && !chequeProblem ? { orgId: activeOrgId, startDate: dateInputToMs(chequeStart), endDate: dateInputToMs(chequeEnd) } : "skip"
  );
  const aging = useQuery(api.collections.agingReport, activeOrgId ? { orgId: activeOrgId } : "skip");
  const approvals = useQuery(
    api.collections.listApprovals,
    activeOrgId && canApprove ? { orgId: activeOrgId, status: "PENDING" } : "skip"
  );
  const reconciliations = useQuery(api.collections.listReconciliations, activeOrgId ? { orgId: activeOrgId } : "skip");

  const depositCheque = useMutation(api.collections.depositCheque);
  const respondApproval = useMutation(api.collections.respondToApproval);
  const reviewReconciliation = useMutation(api.collections.reviewCashierReconciliation);
  const commandId = useCommandIdentity();
  const [busyChequeAction, setBusyChequeAction] = useState<{ id: string; action: "deposit" } | null>(null);

  if (!activeOrgId) return null;

  async function runChequeAction(cheque: ChequeRow) {
    const confirmed = window.confirm(t("ConfirmChequeDeposit" as any));
    if (!confirmed) return;
    setBusyChequeAction({ id: cheque._id, action: "deposit" });
    try {
      await depositCheque({ orgId: activeOrgId!, chequeId: cheque._id, ...reviewedChequeRow(cheque) });
      toast.success(t("CollectionToastChequeDeposited" as any));
    } catch (error) {
      toast.error(collectionActionErrorMessage(error, locale, t));
    } finally {
      setBusyChequeAction(null);
    }
  }

  async function decideApproval(row: ApprovalRow, status: "APPROVED" | "REJECTED") {
    try {
      // The decision is part of the intent: approving and then rejecting the
      // same request are two different commands, not a retry of one.
      const intent = `collection-approval:${row._id}:${status}`;
      await respondApproval({
        orgId: activeOrgId!,
        requestId: row._id,
        status,
        idempotencyKey: commandId.for(intent),
      });
      commandId.retire(intent);
      toast.success(status === "APPROVED" ? t("CollectionToastRequestApproved" as any) : t("CollectionToastRequestRejected" as any));
    } catch (error) {
      toast.error(collectionActionErrorMessage(error, locale, t));
    }
  }

  async function decideReconciliation(id: Id<"cashierReconciliations">, status: "APPROVED" | "REJECTED") {
    try {
      await reviewReconciliation({ orgId: activeOrgId!, reconciliationId: id, status });
      toast.success(status === "APPROVED" ? t("CollectionToastReconciliationApproved" as any) : t("CollectionToastReconciliationRejected" as any));
    } catch (error) {
      toast.error(collectionActionErrorMessage(error, locale, t));
    }
  }

  return (
    <div className="h-full p-6 space-y-6">
      <div className="grid gap-3 md:grid-cols-5">
        <Metric icon={Landmark} label={t("CollectionOutstanding" as any)} value={formatCurrency(summary?.totalOutstanding ?? 0)} incomplete={summary?.incomplete?.receivables} />
        <Metric icon={AlertTriangle} label={t("CollectionOverdue" as any)} value={formatCurrency(summary?.overdueOutstanding ?? 0)} tone="danger" incomplete={summary?.incomplete?.receivables} />
        <Metric icon={CalendarClock} label={t("CollectionDueToday" as any)} value={formatCurrency(summary?.dueToday ?? 0)} incomplete={summary?.incomplete?.receivables} />
        <Metric icon={HandCoins} label={t("CollectionCollectedToday" as any)} value={formatCurrency(summary?.collectedToday ?? 0)} tone="success" incomplete={summary?.incomplete?.collectedToday} net uncertain={summary?.paymentDateUncertain?.collectedToday} />
        <Metric icon={FileCheck2} label={t("CollectionUpcomingCheques" as any)} value={formatCurrency(summary?.upcomingChequeTotal ?? 0)} incomplete={summary?.incomplete?.upcomingCheques} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">{t("CollectionsTitle" as any)}</h2>
          <p className="text-sm text-muted-foreground">{t("CollectionsDesc" as any)}</p>
        </div>
        {canManage && <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setReconcileOpen(true)}>
            <ShieldCheck className="me-2 h-4 w-4" />
            {t("ReconcileCashier" as any)}
          </Button>
          <Button onClick={() => setReceivableDialog(true)}>
            <Plus className="me-2 h-4 w-4" />
            {t("NewReceivable" as any)}
          </Button>
        </div>}
      </div>

      <Tabs defaultValue={tab ?? "receivables"} className="space-y-4">
        {/* SCRUM-724: seven sub-tabs are ~650px wide; on a phone the strip scrolls
            inside its own frame so Approvals (the refund queue) stays reachable. */}
        <TabsList className="max-w-full justify-start overflow-x-auto bg-muted/50 border border-border">
          <TabsTrigger value="receivables">{t("Receivables" as any)}</TabsTrigger>
          <TabsTrigger value="cheques">{t("Cheques" as any)}</TabsTrigger>
          <TabsTrigger value="paymentLinks">{t("PaymentLinks" as any)}</TabsTrigger>
          <TabsTrigger value="cashDrawer">{t("CashDrawer" as any)}</TabsTrigger>
          <TabsTrigger value="payments">{t("Payments" as any)}</TabsTrigger>
          <TabsTrigger value="reports">{t("Reports" as any)}</TabsTrigger>
          {(canApprove || canManage) && <TabsTrigger value="approvals">{t("Approvals" as any)}</TabsTrigger>}
        </TabsList>

        <TabsContent value="receivables" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Select value={receivableStatus} onValueChange={setReceivableStatus}>
              <SelectTrigger className="w-[220px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["ALL", "OPEN", "PARTIALLY_PAID", "OVERDUE", "RESCHEDULED", "PAID", "CANCELLED", "REFUNDED"].map((status) => (
                  <SelectItem key={status} value={status}>{collectionLabel(t, status)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex gap-1 rounded-md border border-border p-1">
              <Button
                size="sm"
                variant={receivablesView === "list" ? "secondary" : "ghost"}
                onClick={() => setReceivablesView("list")}
              >
                <List className="h-3.5 w-3.5" />
                {t("ListView" as any)}
              </Button>
              <Button
                size="sm"
                variant={receivablesView === "calendar" ? "secondary" : "ghost"}
                onClick={() => setReceivablesView("calendar")}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {t("InstallmentCalendar" as any)}
              </Button>
            </div>
          </div>

          {isLegacyCollectionRefundDisabled() && canManage && (
            <p role="status" className="text-xs text-muted-foreground" data-testid="collection-refund-pilot-notice">
              {t(REFUND_BLOCKED_KEY as any)}
            </p>
          )}

          {receivablesView === "calendar" ? (
            <InstallmentCalendar />
          ) : (
          <div className="rounded-md border border-border overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>{t("Due" as any)}</TableHead>
                  <TableHead>{t("Customer" as any)}</TableHead>
                  <TableHead>{t("Source" as any)}</TableHead>
                  <TableHead>{t("Status" as any)}</TableHead>
                  <TableHead className="text-right">{t("Original" as any)}</TableHead>
                  <TableHead className="text-right">{t("CollectionOutstanding" as any)}</TableHead>
                  <TableHead className="text-right">{t("Actions" as any)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!receivables ? (
                  <EmptyRow colSpan={7} label={t("LoadingReceivables" as any)} />
                ) : receivables.length === 0 ? (
                  <EmptyRow colSpan={7} label={t("NoReceivablesFound" as any)} />
                ) : (
                  receivables.map((row) => (
                    <TableRow key={row._id}>
                      <TableCell className="font-medium">{formatDate(row.dueDate, locale)}</TableCell>
                      <TableCell>
                        <div className="font-medium">{row.customerName}</div>
                        <div className="text-xs text-muted-foreground">{row.vehicleLabel || row.title}</div>
                      </TableCell>
                      <TableCell>{collectionLabel(t, row.sourceType)}</TableCell>
                      <TableCell><StatusBadge status={row.status} /></TableCell>
                      <TableCell className="text-right">{formatCurrency(row.originalAmount)}</TableCell>
                      <TableCell className="text-right font-semibold">{formatCurrency(row.outstandingAmount)}</TableCell>
                      <TableCell className="text-right">
                        {canManage && <div className="flex justify-end gap-1">
                          <Button aria-label={t("RecordPayment" as any)} title={t("RecordPayment" as any)} size="sm" variant="outline" onClick={() => setPaymentTarget(row)} disabled={row.outstandingAmount <= 0}>
                            <Banknote className="h-3.5 w-3.5" />
                          </Button>
                          <Button aria-label={t("RegisterCheque" as any)} title={t("RegisterCheque" as any)} size="sm" variant="outline" onClick={() => setChequeTarget(row)} disabled={row.outstandingAmount <= 0}>
                            <FileCheck2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button aria-label={t("Reschedule" as any)} title={t("Reschedule" as any)} size="sm" variant="outline" onClick={() => setApprovalTarget({ receivable: row, type: "RESCHEDULE" })}>
                            <CalendarClock className="h-3.5 w-3.5" />
                          </Button>
                          <Button aria-label={t((isLegacyCollectionRefundDisabled() ? REFUND_BLOCKED_KEY : "Refund") as any)} title={t((isLegacyCollectionRefundDisabled() ? REFUND_BLOCKED_KEY : "Refund") as any)} size="sm" variant="outline" disabled={isLegacyCollectionRefundDisabled()} onClick={() => setApprovalTarget({ receivable: row, type: "REFUND" })}>
                            <RotateCcw className="h-3.5 w-3.5" />
                          </Button>
                        </div>}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          )}
          {receivablesView === "list" && receivableLoadStatus === "CanLoadMore" && (
            <Button variant="outline" onClick={() => loadMoreReceivables(75)}>{t("LoadMore" as any)}</Button>
          )}
        </TabsContent>

        <TabsContent value="cheques" className="space-y-3">
          <Select value={chequeStatus} onValueChange={setChequeStatus}>
            <SelectTrigger className="w-[220px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {["ALL", "HELD", "DEPOSITED", "CLEARED", "RETURNED", "REPLACED", "CANCELLED"].map((status) => (
                <SelectItem key={status} value={status}>{collectionLabel(t, status)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="rounded-md border border-border overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>{t("ChequeDate" as any)}</TableHead>
                  <TableHead>{t("Customer" as any)}</TableHead>
                  <TableHead>{t("Bank" as any)}</TableHead>
                  <TableHead>{t("Number" as any)}</TableHead>
                  <TableHead>{t("Status" as any)}</TableHead>
                  <TableHead className="text-right">{t("Amount" as any)}</TableHead>
                  <TableHead className="text-right">{t("Actions" as any)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!cheques ? (
                  <EmptyRow colSpan={7} label={t("LoadingCheques" as any)} />
                ) : cheques.length === 0 ? (
                  <EmptyRow colSpan={7} label={t("NoChequesFound" as any)} />
                ) : (
                  cheques.map((cheque) => (
                    <TableRow key={cheque._id}>
                      <TableCell className="font-medium">{formatDate(cheque.chequeDate, locale)}</TableCell>
                      <TableCell>
                        <div className="font-medium">{cheque.customerName}</div>
                        <div className="text-xs text-muted-foreground">{cheque.receivableTitle || cheque.vehicleLabel || "-"}</div>
                        {cheque.isFinanceCompanyCheque && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline">{t("FcChequeBadge" as any)}</Badge>
                            <span className="text-xs text-muted-foreground">
                              {cheque.drawerName ? (
                                <DrawerLine template={t("FcDrawerLine" as any)} name={cheque.drawerName} />
                              ) : (
                                t("FcDrawerUnverified" as any)
                              )}
                            </span>
                          </div>
                        )}
                      </TableCell>
                      <TableCell>{cheque.bank}</TableCell>
                      <TableCell>{cheque.chequeNumber}</TableCell>
                      <TableCell>
                        <StatusBadge status={cheque.status} />
                        {cheque.invoiceSaleStatus === "CANCELLED" && (cheque.status === "HELD" || cheque.status === "DEPOSITED") && (
                          <div className="text-xs text-muted-foreground">
                            {t(cheque.status === "HELD" ? "RetainedCreditChequeCancelledHeld" : "RetainedCreditChequeBecomesCredit" as any)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold">{formatStoredChequeFace(cheque, locale) ?? formatCurrency(cheque.amount)}</TableCell>
                      <TableCell className="text-right">
                        {canManage && (
                          <ChequeRowActions
                            cheque={cheque}
                            isBusy={busyChequeAction?.id === cheque._id}
                            isDepositing={busyChequeAction?.id === cheque._id && busyChequeAction?.action === "deposit"}
                            returnBlocked={returnBlockedByPilot(cheque)}
                            onDeposit={() => runChequeAction(cheque)}
                            onClear={() => setClearTarget(cheque)}
                            onReturn={() => setReturnTarget(cheque)}
                            onReplace={() => setReplaceTarget(cheque)}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {chequeLoadStatus === "CanLoadMore" && <Button variant="outline" onClick={() => loadMoreCheques(75)}>{t("LoadMore" as any)}</Button>}
        </TabsContent>

        <TabsContent value="paymentLinks">
          <PaymentLinksPanel />
        </TabsContent>

        <TabsContent value="cashDrawer">
          <CashDrawerPanel />
        </TabsContent>

        <TabsContent value="payments" className="space-y-3">
          <PaymentsTable payments={payments} paymentLoadStatus={paymentLoadStatus} loadMorePayments={loadMorePayments} />
        </TabsContent>

        <TabsContent value="reports" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <ReportPanel title={t("DailyCollectionList" as any)}>
              <div className="flex items-end gap-2">
                <Input type="date" value={reportDate} onChange={(event) => setReportDate(event.target.value)} className="max-w-[180px]" />
                {!dayProblem && <div className="text-sm font-semibold text-foreground">{formatCurrency(dailyReport?.total ?? 0)}</div>}
              </div>
              <ReportDatesAlert problem={dayProblem} single />
              {!dayProblem && <MethodTotals totals={dailyReport?.totalsByMethod ?? {}} />}
              <IncompleteReportNotice incomplete={dailyReport?.incomplete} net uncertain={dailyReport?.paymentDateUncertain} />
            </ReportPanel>

            <ReportPanel title={t("UpcomingChequeReport" as any)}>
              <div className="flex flex-wrap items-end gap-2">
                <Input type="date" value={chequeStart} onChange={(event) => setChequeStart(event.target.value)} className="max-w-[180px]" />
                <Input type="date" value={chequeEnd} onChange={(event) => setChequeEnd(event.target.value)} className="max-w-[180px]" />
                {!chequeProblem && <div className="text-sm font-semibold text-foreground">{formatCurrency(chequeReport?.total ?? 0)}</div>}
              </div>
              <ReportDatesAlert problem={chequeProblem} />
              <div className="max-h-48 overflow-y-auto text-sm">
                {(chequeReport?.rows ?? []).slice(0, 8).map((cheque: { _id: string; customerName: string; bank: string; chequeNumber: string; amount: number }) => (
                  <div key={cheque._id} className="flex justify-between border-b border-border py-2">
                    <span>{cheque.customerName} · {cheque.bank} #{cheque.chequeNumber}</span>
                    <span className="font-medium">{formatCurrency(cheque.amount)}</span>
                  </div>
                ))}
              </div>
              <IncompleteReportNotice incomplete={chequeReport?.incomplete} />
            </ReportPanel>
          </div>

          <ReportPanel title={t("OverdueReceivablesAging" as any)}>
            <div className="grid gap-3 md:grid-cols-5">
              {[
                [t("Current" as any), aging?.current],
                ["1-30", aging?.days1To30],
                ["31-60", aging?.days31To60],
                ["61-90", aging?.days61To90],
                ["90+", aging?.over90],
              ].map(([label, bucket]) => (
                <div key={label as string} className="rounded-md border border-border p-3">
                  <p className="text-xs text-muted-foreground">{label as string}</p>
                  <p className="text-lg font-semibold">{formatCurrency((bucket as { amount: number } | undefined)?.amount ?? 0)}</p>
                  <p className="text-xs text-muted-foreground">{t("CollectionItemCount" as any).replace("{count}", String((bucket as { count: number } | undefined)?.count ?? 0))}</p>
                </div>
              ))}
            </div>
            <IncompleteReportNotice incomplete={aging?.incomplete} />
          </ReportPanel>

          <ReportPanel title={t("CashierReconciliations" as any)}>
            <div className="rounded-md border border-border overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>{t("Date" as any)}</TableHead>
                    <TableHead>{t("Cashier" as any)}</TableHead>
                    <TableHead>{t("Status" as any)}</TableHead>
                    <TableHead className="text-right">{t("Expected" as any)}</TableHead>
                    <TableHead className="text-right">{t("Counted" as any)}</TableHead>
                    <TableHead className="text-right">{t("Difference" as any)}</TableHead>
                    {canApprove && <TableHead className="text-right">{t("Review" as any)}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!reconciliations || reconciliations.length === 0 ? (
                    <EmptyRow colSpan={canApprove ? 7 : 6} label={t("NoReconciliationsYet" as any)} />
                  ) : (
                    reconciliations.map((row) => (
                      <TableRow key={row._id}>
                        <TableCell>{formatDate(row.businessDate, locale)}</TableCell>
                        <TableCell>{row.cashierName}</TableCell>
                        <TableCell><StatusBadge status={row.status} /></TableCell>
                        <TableCell className="text-right">{formatCurrency(row.expectedCash)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(row.countedCash)}</TableCell>
                        <TableCell className="text-right">{formatCurrency(row.difference)}</TableCell>
                        {canApprove && (
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="outline" disabled={row.status !== "SUBMITTED"} onClick={() => decideReconciliation(row._id, "APPROVED")}>{t("Approve" as any)}</Button>
                              <Button size="sm" variant="outline" disabled={row.status !== "SUBMITTED"} onClick={() => decideReconciliation(row._id, "REJECTED")}>{t("Reject" as any)}</Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </ReportPanel>
        </TabsContent>

        {(canApprove || canManage) && (
          <TabsContent value="approvals">
            {/* SCRUM-724: the Approvals tab is shared. The collection-approval table is
                approver-only; the refund queue serves approvers (decide) and finance
                managers (pay out) under the default role templates. */}
            {canApprove && <div className="rounded-md border border-border overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>{t("Customer" as any)}</TableHead>
                    <TableHead>{t("Receivable" as any)}</TableHead>
                    <TableHead>{t("TypeLabel" as any)}</TableHead>
                    <TableHead>{t("PaymentMethodLabel" as any)}</TableHead>
                    <TableHead>{t("RequestedBy" as any)}</TableHead>
                    <TableHead className="text-right">{t("Amount" as any)}</TableHead>
                    <TableHead className="text-right">{t("Decision" as any)}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!approvals || approvals.length === 0 ? (
                    <EmptyRow colSpan={7} label={t("NoPendingCollectionApprovals" as any)} />
                  ) : (
                    approvals.map((row) => (
                      <TableRow key={row._id}>
                        <TableCell className="font-medium">{row.customerName}</TableCell>
                        <TableCell>{row.receivableTitle}</TableCell>
                        <TableCell>{collectionLabel(t, row.requestType)}</TableCell>
                        <TableCell>{row.disbursementMethod ? collectionLabel(t, row.disbursementMethod) : "-"}</TableCell>
                        <TableCell>{row.requestedByName}</TableCell>
                        <TableCell className="text-right">{row.requestedAmount ? formatCurrency(row.requestedAmount) : "-"}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="outline" disabled={row.requestType === "REFUND" && isLegacyCollectionRefundDisabled()} title={row.requestType === "REFUND" && isLegacyCollectionRefundDisabled() ? t(REFUND_BLOCKED_KEY as any) : undefined} onClick={() => decideApproval(row, "APPROVED")}>{t("Approve" as any)}</Button>
                            <Button size="sm" variant="outline" onClick={() => decideApproval(row, "REJECTED")}>{t("Reject" as any)}</Button>
                          </div>
                          {row.requestType === "REFUND" && isLegacyCollectionRefundDisabled() && (
                            <p className="mt-1 text-xs text-muted-foreground" data-testid="collection-refund-pilot-disabled">
                              {t(REFUND_BLOCKED_KEY as any)}
                            </p>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>}
            <MoneySurfaceErrorBoundary
              key={activeOrgId}
              fallback={
                <div role="alert" className="mt-4 rounded-md border border-border px-4 py-6 text-center text-sm text-destructive">
                  {t("RetainedCreditRefundsLoadFailed")}
                </div>
              }
            >
              <RetainedCreditRefundsSection orgId={activeOrgId} canApprove={canApprove} canManage={canManage}
                payoutAvailable={summary?.retainedCreditPayoutAvailable === true} />
            </MoneySurfaceErrorBoundary>
          </TabsContent>
        )}
      </Tabs>

      {canManage && <>
        <ReceivableDialog open={receivableDialog} onOpenChange={setReceivableDialog} />
        <PaymentDialog receivable={paymentTarget} onOpenChange={(open) => !open && setPaymentTarget(null)} />
        <ChequeDialog receivable={chequeTarget} onOpenChange={(open) => !open && setChequeTarget(null)} />
        <KeyedApprovalRequestDialog target={approvalTarget} onOpenChange={(open) => !open && setApprovalTarget(null)} />
        <ReplaceChequeDialog cheque={replaceTarget} onOpenChange={(open) => !open && setReplaceTarget(null)} />
        <ReturnChequeDialog key={returnTarget?._id ?? "closed"} cheque={returnTarget}
          onOpenChange={(open) => !open && setReturnTarget(null)} />
        <ClearChequeBankDialog orgId={activeOrgId} chequeId={clearTarget?._id ?? null}
          chequeLabel={clearTarget ? `${clearTarget.bank} #${clearTarget.chequeNumber}` : ""} reviewed={clearTarget ? reviewedChequeRow(clearTarget) : undefined}
          onClose={() => setClearTarget(null)}
          onCleared={() => toast.success(t("CollectionToastChequeCleared" as any))} />
        <ReconciliationDialog open={reconcileOpen} onOpenChange={setReconcileOpen} />
      </>}
    </div>
  );
}
