import { reviewedRun } from "./exactAmount";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dayLabel, todayText, dayText } from "./planDates";
import { useState } from "react";
import { ChevronDown, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableRow, TableCell } from "@/components/ui/table";
import {
  Modal,
  PaymentFields,
  PaymentSummary,
  Confirm,
  Money,
  RunBadge,
  Ledger,
  MobileLabel,
  period,
  State,
  type Payment,
} from "./PayrollUI";
import { PayslipButton } from "./PayslipButton";
import type { Payroll, Run } from "./usePayroll";

export function CreateRun({
  p,
  close,
  currentOpen,
}: {
  p: Payroll;
  close: () => void;
  currentOpen?: boolean;
}) {
  const { t } = p;
  return (
    <Modal
      title={t("PayNew")}
      description={
        currentOpen ? t("PayMonthOpen") + " " + t("PayPeriod") : t("PayPeriod")
      }
      close={close}
    >
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label>
          {t("Month")}
          <Input
            className="mt-2"
            type="number"
            min="1"
            max="12"
            value={p.runMonth}
            onChange={(e) => p.setRunMonth(e.target.value)}
          />
        </label>
        <label>
          {t("Year")}
          <Input
            className="mt-2"
            type="number"
            value={p.runYear}
            onChange={(e) => p.setRunYear(e.target.value)}
          />
        </label>
      </div>
      <Button
        onClick={async () => {
          if (await p.create()) close();
        }}
      >
        {t("CreateRun")}
      </Button>
    </Modal>
  );
}

function Actions({ p: payroll, r }: { p: Payroll; r: Run }) {
  const p = { ...payroll, code: r.currency ?? payroll.code };
  const { t } = p,
    id = r._id;
  const frozen = p.payments?.[id];
  const method = frozen?.method ?? p.payMethods[id] ?? "BANK_TRANSFER",
    retry = !!frozen && !frozen.sending;
  const payment: Payment = {
    p,
    id: "payroll-paying-bank-" + id,
    method,
    bankId: frozen?.bankId ?? p.payBankIds[id] ?? "",
    locked: !!frozen,
    retry,
    frozen: retry ? frozen.bankName : null,
    showBank: method !== "CASH",
    chooseBank: (v) => p.setPayBankIds((m) => ({ ...m, [id]: v })),
    chooseMethod: (v) => {
      p.setPayMethods((m) => ({ ...m, [id]: v }));
      p.setPayBankIds((m) => ({ ...m, [id]: "" }));
    },
  };
  // A retry must use the frozen bank even if it has since left the options.
  const validSource =
    method === "CASH" ||
    (retry ? !!payment.bankId : p.bankIsOffered(payment.bankId));
  const source =
    method === "CASH"
      ? t("PayCashSource")
      : (payment.frozen ??
        p.payrollBanks?.banks.find((bank) => bank._id === payment.bankId)
          ?.name);
  const people = p.runItems && (
    <span>
      {t(p.runItems.length === 1 ? "PayPerson" : "PayPeople").replace(
        "{count}",
        String(p.runItems.length),
      )}
    </span>
  );
  const approve = t(r.status === "DRAFT" ? "PayApproveRun" : "Reapprove");
  const summary = (
    <>
      <p className="font-semibold">{period(p, r)}</p>
      <p>
        {t("PayNet")} · <Money p={p} minor value={r.totalNetMinor} />
      </p>
    </>
  );
  if (!p.canManage || r.status === "PAID" || r.status === "CANCELLED")
    return null;
  if (r.status === "DRAFT" || r.status === "NEEDS_REAPPROVAL")
    return (
      <div className="grid gap-4 border-t pt-4 text-sm text-muted-foreground sm:grid-cols-[1fr_1.45fr]">
        {r.status === "DRAFT" && (
          <div className="flex flex-col items-start justify-between gap-2 max-sm:order-last max-sm:border-t max-sm:pt-3 sm:border-e sm:pe-4">
            <p>{t("PayConfirmCancel")}</p>
            <Confirm
              action={t("PayCancel")}
              danger
              onConfirm={() => p.cancel(id)}
            >
              <p>{t("PayConfirmCancel")}</p>
              {summary}
            </Confirm>
          </div>
        )}
        <div className="flex flex-col gap-2 [&_p]:text-balance sm:items-end sm:text-end sm:only:col-span-2">
          <p>
            {t(r.status === "DRAFT" ? "PayApproveEffect" : "PayAgainEffect")}
          </p>
          <Confirm
            action={approve}
            trigger={
              <>
                <span className="inline-flex gap-1.5">
                  {approve} <Money p={p} minor value={r.totalNetMinor} />
                </span>
                {people && (
                  <span>
                    {t("PayFor")} {people}
                  </span>
                )}
              </>
            }
            key={JSON.stringify(p.runItems?.map((i) => i.reviewKey))}
            disabled={
              !Number.isSafeInteger(r.totalNetMinor) ||
              !Number.isSafeInteger(r.totalGrossMinor) ||
              !p.runItems?.length ||
              p.runItems.some(
                (i) => i.reviewBlocked || i.runId !== id || !i.reviewKey,
              )
            }
            onConfirm={() =>
              p.approve(
                id,
                (p.runItems ?? []).map((i) => i.reviewKey),
              )
            }
          >
            <p>
              {t(r.status === "DRAFT" ? "PayApproveEffect" : "PayAgainEffect")}
            </p>
            {summary}
            {people}
            <ul className="divide-y">
              {p.runItems?.map((i) => (
                <li key={i._id} className="space-y-1 py-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>{i.userName}</strong>
                    <Money
                      p={p}
                      minor
                      value={i.netMinor}
                      currency={i.currency}
                    />
                  </div>
                  {i.inactive && <span>{t("PayInactive")}</span>}
                  <DeductionLines p={p} item={i} />
                </li>
              ))}
            </ul>
            <p>
              {t("PayGross")} · <Money p={p} minor value={r.totalGrossMinor} />
            </p>
          </Confirm>
        </div>
      </div>
    );
  return (
    <div className="flex flex-wrap items-start justify-end gap-2 border-t pt-2 max-sm:[&>*]:w-full">
      {r.status === "APPROVED" && (
        <>
          <div className="grid w-full gap-2 sm:grid-cols-[1fr_1.4fr]">
            <PaymentFields
              {...payment}
              hint={
                !validSource &&
                p.payrollBanks?.banks.length &&
                !p.payrollBanks.truncated
                  ? t("PaySelectFirst")
                  : undefined
              }
            />
          </div>
          <Confirm
            action={t("PayRecord")}
            trigger={
              <>
                <span className="inline-flex items-center gap-2">
                  {t("PayRecord")} <ArrowRight className="rtl:rotate-180" />
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Money p={p} minor value={r.totalNetMinor} /> ·{" "}
                  {people ?? t("Loading")}
                </span>
                {validSource && source && (
                  <span>
                    {t("PayFrom")} <bdi>{source}</bdi>
                  </span>
                )}
              </>
            }
            disabled={
              (!!frozen && !retry) ||
              !validSource ||
              !p.runItems?.length ||
              p.runItems.some((i) => i.runId !== id) ||
              !Number.isSafeInteger(r.totalNetMinor)
            }
            onConfirm={() => p.payRunHandler(id, r.approvalRevision)}
          >
            {summary}
            {people}
            <PaymentSummary {...payment} />
            <ul
              data-payees
              aria-label={t("PayNet")}
              tabIndex={0}
              className="max-h-[30dvh] overflow-auto divide-y border-y text-sm"
            >
              {p.runItems?.map((i) => (
                <li key={i._id} className="flex justify-between gap-2 py-1.5">
                  <bdi>{i.userName}</bdi>
                  <strong>
                    <Money
                      p={p}
                      minor
                      value={i.netMinor}
                      currency={i.currency}
                    />
                  </strong>
                </li>
              ))}
            </ul>
            <p>{t("PayRecordEffect")}</p>
          </Confirm>
        </>
      )}
    </div>
  );
}
function DeductionLines({
  p,
  item,
}: {
  p: Payroll;
  item: NonNullable<Payroll["runItems"]>[number];
}) {
  return (
    <>
      {item.advanceAllocations?.map((row) => {
        const source = p.advances?.find((a) => a._id === row.advanceId);
        return (
          <div
            className="mt-1 grid gap-0.5 whitespace-normal text-xs font-normal text-muted-foreground"
            key={row.advanceId}
          >
            <span>
              {p.t("PayForAdvance")} ·{" "}
              {source && <>{dayLabel(source.date, p.locale)} · </>}
              <bdi>{row.advanceId.slice(-6)}</bdi>
            </span>
            <span>
              {p.t("PayScheduledDay")} · {dayLabel(row.date, p.locale)} ·{" "}
              <Money
                p={p}
                minor
                value={row.amountMinor}
                currency={item.currency}
                deduction
              />
            </span>
          </div>
        );
      })}
    </>
  );
}
export function RunReview({
  p: payroll,
  onPlans,
}: {
  p: Payroll;
  onPlans: () => void;
}) {
  const runItems = useQuery(
    api.payroll.listRunItems,
    payroll.activeOrgId && payroll.openRun
      ? { orgId: payroll.activeOrgId, runId: payroll.openRun }
      : "skip",
  );
  const p = { ...payroll, runItems };
  const [expanded, setExpanded] = useState(false);
  const { t } = p,
    saved = p.runs?.find((run) => run._id === p.openRun),
    close = () => p.setOpenRun(null);
  if (!saved)
    return (
      <Modal
        close={close}
        title={t("PayDetail")}
        description={t(p.runs ? "PayUnavailable" : "Loading")}
      >
        <Button onClick={close}>{t("Close")}</Button>
      </Modal>
    );
  if (
    !p.runItems &&
    (saved.status === "DRAFT" || saved.status === "NEEDS_REAPPROVAL")
  ) {
    return (
      <Modal close={close} title={period(p, saved)} description={t("Loading")}>
        <State text={t("Loading")} />
      </Modal>
    );
  }
  const r = reviewedRun(saved, p.runItems);
  const paymentReview = r.status === "APPROVED";
  const early =
    paymentReview &&
    p.runItems?.some((i) =>
      i.deductions?.some((row) => dayText(row.date) > todayText()),
    );
  const blocked = p.runItems?.some((i) => i.reviewBlocked);
  const hint =
    r.status === "NEEDS_REAPPROVAL"
      ? t("PayrollNeedsReapproval")
      : t(
          !p.canManage
            ? "Payslips"
            : r.status === "APPROVED"
              ? "PayMethodHint"
              : r.status === "DRAFT"
                ? "PayReviewHint"
                : r.status === "PAID"
                  ? "PayRunPaid"
                  : "PayrollStatus_CANCELLED",
        );
  return (
    <Modal
      title={
        <span className="flex flex-wrap items-center gap-3">
          {period(p, r)}
          <RunBadge status={r.status} />
        </span>
      }
      description={hint}
      close={close}
      wide
    >
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 px-4 py-2 dark:bg-slate-800/70">
        {(
          [
            [t("PayGross"), r.totalGrossMinor],
            [t("PayNet"), r.totalNetMinor],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="min-w-0">
            <p className="text-sm text-muted-foreground">{label}</p>
            <strong className="text-lg">
              <Money p={p} currency={r.currency} minor value={value} />
            </strong>
          </div>
        ))}
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold">
            {paymentReview && !expanded ? (
              <>
                <span className="md:hidden">{t("PayNet")}</span>
                <span className="hidden md:inline">{t("Payslips")}</span>
              </>
            ) : (
              t("Payslips")
            )}
            {p.runItems && (
              <span className="rounded-full bg-indigo-500/10 px-2 text-sm text-indigo-700 dark:text-indigo-300">
                {p.runItems.length}
              </span>
            )}
          </h3>
          {!!p.runItems?.length && <PayslipButton p={p} run={r} />}
        </div>
        {r.status !== "PAID" && r.status !== "CANCELLED" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 p-3 text-sm">
            <p
              className={
                early || blocked
                  ? "font-medium text-amber-800 dark:text-amber-300"
                  : ""
              }
            >
              {t(early ? "PayEarly" : blocked ? "PayBlocked" : "PayMonthSkip")}
            </p>
            <Button variant="outline" size="sm" onClick={onPlans}>
              {t("PayAdvances")}
            </Button>
          </div>
        )}
        {!p.runItems?.length ? (
          <State text={t(p.runItems ? "PayNoItems" : "Loading")} />
        ) : (
          <div
            id="run-payslips"
            aria-label={t("Payslips")}
            role="region"
            className={
              "md:[&_td]:!py-1.5 max-md:[&_tfoot_tr]:!py-1 md:max-h-[43dvh] md:overflow-auto max-md:[&_tbody>tr]:gap-y-1 max-md:[&_tbody>tr]:py-2 " +
              (expanded
                ? ""
                : paymentReview
                  ? "max-md:max-h-[36dvh] max-md:overflow-auto max-md:[&_tbody>tr]:grid-cols-[minmax(0,1fr)_auto_auto] max-md:[&_tbody>tr]:!py-0 max-md:[&_td:first-child]:col-span-1 max-md:[&_tbody_td:nth-child(2)]:hidden max-md:[&_tbody_td:nth-child(3)]:hidden max-md:[&_tbody_td>span]:hidden max-md:[&_tbody_td:nth-child(4)]:text-xs max-md:[&_tbody_td:first-child>div]:flex-row-reverse max-md:[&_tbody_td:first-child>div]:justify-end"
                  : "max-md:[&_tbody>tr:nth-child(n+3)]:hidden")
            }
            tabIndex={0}
          >
            <Ledger
              footer={
                <TableRow className="font-bold">
                  <TableCell colSpan={4} className="max-md:!text-start">
                    <span className="block text-xs font-medium text-muted-foreground">
                      {t("PayGross")}
                    </span>
                    <Money
                      ledger
                      p={p}
                      minor
                      value={r.totalGrossMinor}
                      currency={r.currency}
                    />
                  </TableCell>
                  <TableCell>
                    <span className="block text-xs font-medium text-muted-foreground">
                      {t("PayNet")}
                    </span>
                    <Money
                      ledger
                      p={p}
                      minor
                      value={r.totalNetMinor}
                      currency={r.currency}
                    />
                  </TableCell>
                </TableRow>
              }
              title={t("Payslips")}
              columns={[
                "TeamMember",
                "Salary",
                "Commission",
                "AdvanceDeduction",
                "Net",
              ].map((key) => t(key))}
            >
              {p.runItems.map((item) => (
                <TableRow key={item._id}>
                  <TableCell className="font-medium max-md:col-span-2">
                    <div className="flex items-center justify-between gap-1">
                      <bdi>{item.userName}</bdi>
                      <PayslipButton p={p} run={r} item={item} />
                    </div>
                  </TableCell>
                  <TableCell className="max-md:!text-start">
                    <MobileLabel text={t("Salary")} />
                    <Money
                      ledger
                      p={p}
                      currency={item.currency}
                      minor
                      value={item.baseSalaryMinor}
                    />
                  </TableCell>
                  <TableCell>
                    <MobileLabel text={t("Commission")} />
                    <Money
                      ledger
                      p={p}
                      currency={item.currency}
                      minor
                      value={
                        item.commissionMinor +
                        (item.openingCommissionMinor ?? 0)
                      }
                    />
                  </TableCell>
                  <TableCell
                    className={
                      paymentReview && !expanded && item.advanceDeduction === 0
                        ? "max-md:invisible"
                        : "max-md:!text-start"
                    }
                  >
                    <MobileLabel text={t("AdvanceDeduction")} />
                    <Money
                      ledger
                      p={p}
                      currency={item.currency}
                      minor
                      value={item.advanceDeductionMinor}
                      deduction
                    />
                    <DeductionLines p={p} item={item} />
                  </TableCell>
                  <TableCell className="font-bold">
                    <MobileLabel text={t("Net")} />
                    <Money
                      ledger
                      p={p}
                      currency={item.currency}
                      minor
                      value={item.netMinor}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </Ledger>
          </div>
        )}
        {p.runItems &&
          (paymentReview ? p.runItems.length > 0 : p.runItems.length > 2) && (
            <Button
              className="w-full rounded-lg text-primary dark:text-indigo-300 md:hidden"
              variant="outline"
              aria-expanded={expanded}
              aria-controls="run-payslips"
              onClick={() => setExpanded((v) => !v)}
            >
              {paymentReview
                ? t(expanded ? "PayCompact" : "PayDetails")
                : expanded
                  ? t("PayFewer")
                  : t("PayShowAll").replace(
                      "{count}",
                      String(p.runItems.length),
                    )}
              <ChevronDown className={expanded ? "rotate-180" : ""} />
            </Button>
          )}
      </div>
      <Actions key={r.status + "-" + String(r.approvalRevision)} p={p} r={r} />
    </Modal>
  );
}
