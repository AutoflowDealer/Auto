import { balanceMinor, scheduledEntries } from "./exactAmount";
import { useState } from "react";
import { usePaginatedQuery } from "convex/react";
import {
  CalendarDays,
  ChevronDown,
  Clock3,
  CircleCheck,
  Wallet,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { OverviewPanel } from "@/components/ui/OverviewPanel";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { Money, State } from "./PayrollUI";
import { Repayment } from "./Team";
import { AdvanceOriginBadge } from "./AdvanceOriginBadge";
import { AdvanceSchedule } from "./AdvanceSchedule";
import { dayLabel, dayText, todayText } from "./planDates";
import type { Advance, Payroll } from "./usePayroll";

type Props = { p: Payroll; a: Advance };
function History({ p, a }: Props) {
  const { t } = p;
  const { results, status, loadMore } = usePaginatedQuery(
    api.payroll.listAdvanceRepayments,
    p.activeOrgId ? { orgId: p.activeOrgId, advanceId: a._id } : "skip",
    { initialNumItems: 12 },
  );
  return (
    <div>
      <h4 className="mb-2 font-semibold">{t("PayRepaymentHistory")}</h4>
      {status === "LoadingFirstPage" ? (
        <p>{t("Loading")}</p>
      ) : (
        !results.length && (
          <p className="text-muted-foreground">
            {t(a.recoveredMinor ? "PayNoHistory" : "PayHistoryEmpty")}
          </p>
        )
      )}
      <ul className="divide-y">
        {results.map((entry) => (
          <li
            key={entry.id}
            className="flex flex-wrap justify-between gap-2 py-2"
          >
            <div>
              <span className="inline-flex items-center gap-2">
                <CircleCheck size={15} className="text-teal-600" />
                {t(entry.source === "PAYROLL" ? "PayFromRun" : "PayDirect")}
              </span>
              <p>
                {t("PayActualDay")} · {dayLabel(entry.date, p.locale)}
              </p>
              {entry.plannedDate != null && (
                <p className="text-xs text-muted-foreground">
                  {t("PayScheduledDay")} ·{" "}
                  {dayLabel(entry.plannedDate, p.locale)}
                </p>
              )}
            </div>
            <strong>
              <Money p={p} value={entry.amount} currency={a.currency} />
            </strong>
          </li>
        ))}
      </ul>
      {status === "CanLoadMore" && (
        <Button variant="outline" onClick={() => loadMore(12)}>
          {t("PayMore")}
        </Button>
      )}
      {status === "LoadingMore" && <p role="status">{t("Loading")}</p>}
    </div>
  );
}

function AdvanceRow({ p, a }: Props) {
  const { t } = p;
  const [detail, setDetail] = useState(false);
  const [action, setAction] = useState<"plan" | "direct" | null>(null);
  const close = () => setAction(null);
  const open = a.status === "OUTSTANDING";
  const rows = scheduledEntries(a);
  const today = todayText();
  const next = rows.find((row) => dayText(row.date) >= today);
  const earlier = rows.filter((row) => dayText(row.date) < today);
  const retry = p.uncertainRecoveries.has(a._id);
  const manage = p.canManage && !a.selfRestricted;
  const money = (value: number) => (
    <Money p={p} minor value={value} currency={a.currency} />
  );
  const date = (time: number) => dayLabel(time, p.locale);
  return (
    <li className="min-w-0 py-5 first:pt-1 last:pb-1">
      <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="grid size-10 shrink-0 place-items-center rounded-full bg-indigo-100 font-semibold text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100"
          >
            {a.userName?.trim()?.slice(0, 1) || "—"}
          </span>
          <div>
            <h3 className="font-semibold">{a.userName}</h3>
            <p className="text-sm text-muted-foreground">
              {t("PayIssueDay")} · {date(a.date)} · <bdi>{a._id.slice(-6)}</bdi>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
              <span
                className={
                  open
                    ? "text-amber-800 dark:text-amber-300"
                    : "text-teal-800 dark:text-teal-300"
                }
              >
                {t("AdvanceStatus_" + a.status)}
              </span>
              <AdvanceOriginBadge
                prepaidReclassificationId={a.prepaidReclassificationId}
              />
            </div>
          </div>
        </div>
        <dl className="grid min-w-0 grid-cols-3 gap-x-3 gap-y-1">
          {(
            [
              ["PayAmount", a.amountMinor],
              ["PayCleared", a.recoveredMinor],
              ["PayBalance", balanceMinor(a)],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{t(key)}</dt>
              <dd
                className={
                  "mt-1 text-sm tabular-nums " +
                  (key === "PayBalance" ? "font-bold" : "font-medium")
                }
              >
                {money(value)}
              </dd>
            </div>
          ))}
        </dl>
        <div className="text-sm">
          {open &&
            (rows.length ? (
              <>
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <CalendarDays size={15} />
                  {t(next ? "PayNext" : "PayUnapplied")}
                </p>
                <p className="mt-1 font-semibold">
                  {date((next ?? rows[0]).date)} ·{" "}
                  {money((next ?? rows[0]).amountMinor)}
                </p>
                {next && earlier.length > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("PayUnapplied")} · {earlier.length}
                  </p>
                )}
              </>
            ) : (
              <p className="text-muted-foreground">{t("PayNoPlan")}</p>
            ))}
          {!open && (
            <p className="text-muted-foreground">
              {t("AdvanceStatus_" + a.status)}
            </p>
          )}
        </div>
      </div>
      {a.note && (
        <p className="mt-3 text-sm text-muted-foreground" dir="auto">
          {a.note}
        </p>
      )}
      {retry && (
        <p
          role="status"
          className="mt-3 text-sm text-amber-800 dark:text-amber-200"
        >
          {t("PayUncertain")}
        </p>
      )}
      {open && !a.eligibleEmployee && !!rows.length && (
        <p className="mt-3 text-sm">{t("PayInactiveHint")}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="me-auto gap-2 text-muted-foreground"
          aria-expanded={detail}
          aria-controls={"history-" + a._id}
          onClick={() => setDetail(!detail)}
        >
          <Clock3 />
          {t("PayDetails")}
          <ChevronDown className={detail ? "rotate-180" : ""} />
        </Button>
        {manage && open && (a.eligibleEmployee || rows.length > 0) && (
          <Button
            variant="outline"
            className="rounded-xl"
            disabled={retry || p.recoveringIds.has(a._id)}
            onClick={() => setAction("plan")}
          >
            <CalendarDays />
            {t(rows.length ? "PayEditPlan" : "PaySetPlan")}
          </Button>
        )}
        {manage && (open || retry) && (
          <Button
            variant="secondary"
            className="rounded-xl"
            onClick={() => setAction("direct")}
          >
            <Wallet />
            {t(retry ? "PayRetry" : "PayRecover")}
          </Button>
        )}
      </div>
      <div id={"history-" + a._id} hidden={!detail}>
        {detail && (
          <div className="mt-3 grid gap-5 rounded-xl bg-muted/45 p-4 text-sm md:grid-cols-2">
            <div>
              <h4 className="mb-2 font-semibold">{t("PayPlan")}</h4>
              {!rows.length ? (
                <p className="text-muted-foreground">{t("PayNoPlan")}</p>
              ) : (
                <ol className="divide-y">
                  {rows.map((row) => (
                    <li
                      className="flex flex-wrap justify-between gap-2 py-2"
                      key={row.date}
                    >
                      <span>{date(row.date)}</span>
                      <strong>{money(row.amountMinor)}</strong>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <MoneySurfaceErrorBoundary
              fallback={<p role="alert">{t("PayError")}</p>}
            >
              <History p={p} a={a} />
            </MoneySurfaceErrorBoundary>
          </div>
        )}
      </div>
      {manage && action === "plan" && (
        <AdvanceSchedule p={p} advance={a} close={close} />
      )}
      {manage && action === "direct" && <Repayment p={p} a={a} close={close} />}
    </li>
  );
}

export function Advances({ p }: { p: Payroll }) {
  const { t } = p;
  const [employee, setEmployee] = useState("");
  const [status, setStatus] = useState("");
  const all = p.advances ?? [];
  const people = new Map(all.map((a) => [a.userId, a.userName]));
  const visible = all
    .filter(
      (a) =>
        (!employee || a.userId === employee) &&
        (!status || a.status === status),
    )
    .sort(
      (a, b) =>
        Number(b.status === "OUTSTANDING") -
          Number(a.status === "OUTSTANDING") || b.date - a.date,
    );
  const select = "max-w-full rounded-xl border bg-background px-3 py-2 text-sm";
  return (
    <OverviewPanel>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t("SalaryAdvances")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("PayHowRecovered")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            className={select}
            aria-label={t("TeamMember")}
            value={employee}
            onChange={(e) => setEmployee(e.target.value)}
          >
            <option value="">{t("PayAllTeam")}</option>
            {[...people].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select
            className={select}
            aria-label={t("Status")}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">{t("PayLedger")}</option>
            {["OUTSTANDING", "RECOVERED", "WRITTEN_OFF"].map((key) => (
              <option key={key} value={key}>
                {t("AdvanceStatus_" + key)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {visible.length ? (
        <ul className="divide-y">
          {visible.map((a) => (
            <AdvanceRow p={p} a={a} key={a._id} />
          ))}
        </ul>
      ) : (
        <State
          text={t(
            !p.advances
              ? "Loading"
              : all.length
                ? "PayNoMatches"
                : "NoAdvances",
          )}
        />
      )}
    </OverviewPanel>
  );
}
