import { balanceMinor, reviewedRun } from "./exactAmount";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { LockKeyhole, type LucideIcon } from "lucide-react";
import { useState } from "react";
import {
  CalendarDays,
  ArrowRight,
  ChevronRight,
  ClipboardCheck,
  Coins,
  Landmark,
  Check,
} from "lucide-react";
import { OverviewPanel, IconTile } from "@/components/ui/OverviewPanel";
import { TableCell, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Money,
  period,
  RunBadge,
  State,
  MobileLabel,
  Ledger,
} from "./PayrollUI";
import type { Payroll, Run } from "./usePayroll";

function featured(p: Payroll, runs: Run[]) {
  return (
    runs.find((r) => r._id === p.uncertainRun) ??
    runs.find((r) => r.status === "NEEDS_REAPPROVAL") ??
    runs.find((r) => r.status === "APPROVED") ??
    runs.find((r) => r.status === "DRAFT") ??
    runs[0]
  );
}
const heroAction =
  "rounded-lg bg-teal-300 text-slate-950 font-semibold hover:bg-teal-200 focus-visible:ring-white";
function Spotlight({ p, r: saved }: { p: Payroll; r: Run }) {
  const items = useQuery(
    api.payroll.listRunItems,
    p.activeOrgId ? { orgId: p.activeOrgId, runId: saved._id } : "skip",
  );
  const projection = items?.[0];
  const r = reviewedRun(saved, items);
  const { t } = p,
    stage = r.status === "PAID" ? 2 : r.status === "APPROVED" ? 1 : 0;
  return (
    <OverviewPanel featured className="justify-between gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <CalendarDays size={19} />
          {period(p, r)}
        </h2>
        <span className="rounded-full bg-white/15 px-3 py-1 text-sm">
          {t("PayrollStatus_" + r.status)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
        <div>
          <p className="text-sm text-indigo-100">{t("PayNet")}</p>
          <p className="text-2xl font-bold tracking-tight sm:text-3xl lg:text-[2rem]">
            <Money
              p={p}
              currency={r.currency}
              minor
              value={projection ? r.totalNetMinor : undefined}
            />
          </p>
        </div>
        <div className="border-s border-white/25 ps-5">
          <p className="text-sm text-indigo-100">{t("PayGross")}</p>
          <p className="text-lg font-semibold">
            <Money
              p={p}
              currency={r.currency}
              minor
              value={projection ? r.totalGrossMinor : undefined}
            />
          </p>
        </div>
      </div>
      {!!items?.length && (
        <ul
          className="flex flex-wrap gap-3 border-y border-white/15 py-4 sm:gap-x-7"
          aria-label={t("Payslips")}
        >
          {items.slice(0, 6).map((i) => (
            <li key={i._id} className="flex min-w-0 items-center gap-2 text-sm">
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15 font-bold text-teal-100"
              >
                {i.userName?.slice(0, 1) || "—"}
              </span>
              <div className="min-w-0">
                <p className="max-w-40 truncate text-indigo-100">
                  {i.userName}
                </p>
                <strong>
                  <Money p={p} currency={r.currency} minor value={i.netMinor} />
                </strong>
              </div>
            </li>
          ))}
          {items.length > 6 && (
            <li className="self-center text-sm">+{items.length - 6}</li>
          )}
        </ul>
      )}
      {r.status === "NEEDS_REAPPROVAL" ? (
        <p className="text-sm text-amber-100">{t("PayrollNeedsReapproval")}</p>
      ) : (
        r.status !== "CANCELLED" && (
          <ol className="flex items-center text-xs font-medium sm:text-sm">
            {["DRAFT", "APPROVED", "PAID"].map((s, i) => (
              <li
                key={s}
                aria-current={stage === i ? "step" : undefined}
                className={
                  "flex items-center gap-1.5 " +
                  (i ? " flex-1" : "") +
                  (i > stage ? " text-indigo-200" : "")
                }
              >
                {i > 0 && (
                  <span
                    className={
                      "mx-1 h-px flex-1 " +
                      (i <= stage ? "bg-teal-300" : "bg-white/25")
                    }
                  />
                )}
                <span
                  className={
                    "grid size-4 place-items-center rounded-full " +
                    (i <= stage
                      ? "bg-teal-300 text-slate-900"
                      : "border border-white/40")
                  }
                >
                  {i <= stage && <Check size={12} strokeWidth={3} />}
                </span>
                {t(["PayFirst", "PaySecond", "PayThird"][i])}
              </li>
            ))}
          </ol>
        )
      )}
      <Button
        data-open-run
        onClick={() => p.setOpenRun(r._id)}
        className={
          stage === 2 || r.status === "CANCELLED"
            ? "self-start rounded-lg border border-white/40 bg-transparent text-white hover:bg-white/10"
            : heroAction + " self-start"
        }
      >
        {t(
          p.uncertainRun === r._id
            ? "PayRetry"
            : !p.canManage || stage === 2 || r.status === "CANCELLED"
              ? "Payslips"
              : stage === 1
                ? "PayRelease"
                : "PayReview",
        )}
        <ArrowRight className="rtl:rotate-180" />
      </Button>
    </OverviewPanel>
  );
}

function Task({
  label,
  icon,
  count,
  click,
  color,
  truncated,
}: {
  label: string;
  icon: LucideIcon;
  count?: number;
  click: () => void;
  color: string;
  truncated?: boolean;
}) {
  return (
    <button
      type="button"
      className="group flex min-h-[54px] w-full items-center gap-3 rounded py-2 text-start text-sm font-medium enabled:hover:text-primary disabled:font-normal disabled:text-slate-500 dark:disabled:text-slate-400 disabled:[&>strong]:font-normal disabled:[&>span:first-child]:grayscale"
      disabled={!count}
      onClick={click}
    >
      <IconTile icon={icon} color={color} />
      <span className="me-auto">{label}</span>
      <strong className="text-lg tabular-nums">
        <bdi dir="ltr">
          {count ?? "—"}
          {truncated && "+"}
        </bdi>
      </strong>
      <ChevronRight
        size={16}
        className="text-muted-foreground group-disabled:invisible rtl:rotate-180"
      />
    </button>
  );
}
function HeldTask({ p, click }: { p: Payroll; click: () => void }) {
  const data = useQuery(
    api.commissionHolds.listHeldCommissions,
    p.activeOrgId ? { orgId: p.activeOrgId } : "skip",
  );
  return (
    <Task
      label={p.t("PayHeld")}
      icon={LockKeyhole}
      color="bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
      count={data?.held?.length}
      truncated={data?.truncated}
      click={click}
    />
  );
}
export function RunOverview({
  p,
  onAdvances,
  onHeld,
  onCreate,
  onTeam,
  onIssue,
}: {
  p: Payroll;
  onAdvances: () => void;
  onHeld: () => void;
  onCreate: () => void;
  onTeam: () => void;
  onIssue: (id: string) => void;
}) {
  const { t } = p,
    [filter, setFilter] = useState("");
  if (!p.runs)
    return (
      <OverviewPanel>
        <State text={t("Loading")} />
      </OverviewPanel>
    );
  const runs = p.runs,
    r = featured(p, runs);
  const pending = runs.filter(
      (x) => x.status === "DRAFT" || x.status === "NEEDS_REAPPROVAL",
    ),
    approved = runs.filter((x) => x.status === "APPROVED");
  const tasks = [
    {
      label: "PayPending",
      icon: ClipboardCheck,
      color: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
      count: pending.length,
      click: () => p.setOpenRun(pending[0]._id),
    },
    {
      label: "PayAwaiting",
      icon: Landmark,
      color: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
      count: approved.length,
      click: () => p.setOpenRun(approved[0]._id),
    },
    {
      label: "PayOutstanding",
      icon: Coins,
      color: "bg-teal-500/10 text-teal-800 dark:text-teal-300",
      count: p.advances?.filter((a) => a.status === "OUTSTANDING").length,
      click: onAdvances,
    },
  ];
  const taskRow = ({
    label,
    icon,
    color,
    count,
    click,
  }: (typeof tasks)[number]) => (
    <li key={label}>
      <Task
        label={t(label)}
        icon={icon}
        color={color}
        count={count}
        click={click}
      />
    </li>
  );
  const visible = runs.filter((x) => !filter || x.status === filter);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        {r ? (
          <MoneySurfaceErrorBoundary
            key={r._id}
            fallback={<State text={t("PayError")} />}
          >
            <Spotlight p={p} r={r} />
          </MoneySurfaceErrorBoundary>
        ) : (
          <OverviewPanel featured className="items-start justify-center">
            <CalendarDays className="text-teal-300" />
            <h2 className="text-xl font-semibold">
              {t(p.compensation?.length ? "PayReady" : "PayEmpty")}
            </h2>
            <p className="text-sm text-indigo-100">{t("PayEmptyHelp")}</p>
            <Button
              className={heroAction}
              onClick={
                p.canManage && p.compensation?.length ? onCreate : onTeam
              }
            >
              {t(
                p.canManage && p.compensation?.length
                  ? "PayNew"
                  : "MonthlySalaries",
              )}
              <ArrowRight className="rtl:rotate-180" />
            </Button>
          </OverviewPanel>
        )}
        <OverviewPanel>
          <h2 className="mb-2 text-lg font-semibold">{t("PayTasks")}</h2>
          <ul className="divide-y" data-follow-ups>
            {tasks.filter((task) => task.count).map(taskRow)}
            <li>
              <MoneySurfaceErrorBoundary
                fallback={<p role="alert">{t("PayError")}</p>}
              >
                <HeldTask p={p} click={onHeld} />
              </MoneySurfaceErrorBoundary>
            </li>
            {tasks.filter((task) => !task.count).map(taskRow)}
          </ul>
        </OverviewPanel>
      </div>
      <TeamList
        p={p}
        onTeam={onTeam}
        onIssue={onIssue}
        onAdvances={onAdvances}
      />
      <OverviewPanel>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t("PayHistory")}</h2>
          {r && (
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={t("PayFilter")}
              className="h-9 rounded-lg border bg-card px-2 text-sm"
            >
              <option value="">{t("PayAll")}</option>
              {[
                "DRAFT",
                "APPROVED",
                "NEEDS_REAPPROVAL",
                "PAID",
                "CANCELLED",
              ].map((s) => (
                <option value={s} key={s}>
                  {t("PayrollStatus_" + s)}
                </option>
              ))}
            </select>
          )}
        </div>
        {!visible.length ? (
          <State text={t(r ? "PayNothing" : "NoPayrollRuns")} />
        ) : (
          <Ledger
            title={t("PayHistory")}
            columns={["Period", "Gross", "Net", "Status", "Actions"].map(
              (key) => t(key),
            )}
          >
            {visible.map((row) => (
              <TableRow key={row._id}>
                <TableCell className="font-medium">{period(p, row)}</TableCell>
                <TableCell className="max-md:!text-start">
                  <MobileLabel text={t("Gross")} />
                  <Money
                    p={p}
                    currency={row.currency}
                    minor
                    value={
                      row.status === "DRAFT" ||
                      row.status === "NEEDS_REAPPROVAL"
                        ? undefined
                        : row.totalGrossMinor
                    }
                  />
                </TableCell>
                <TableCell className="font-semibold">
                  <MobileLabel text={t("Net")} />
                  {row.status === "DRAFT" ||
                  row.status === "NEEDS_REAPPROVAL" ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      {t("PayReviewNow")}
                    </span>
                  ) : (
                    <Money
                      p={p}
                      currency={row.currency}
                      minor
                      value={row.totalNetMinor}
                    />
                  )}
                </TableCell>
                <TableCell className="max-md:col-start-2 max-md:row-start-1">
                  <RunBadge status={row.status} />
                  {row.status === "NEEDS_REAPPROVAL" &&
                    row.reapprovalReason && (
                      <p className="ms-auto max-w-52 text-xs text-muted-foreground">
                        {t("PayrollNeedsReapproval")}
                      </p>
                    )}
                </TableCell>
                <TableCell className="max-md:col-span-2">
                  <Button
                    variant="ghost"
                    className="rounded-lg text-primary dark:text-indigo-300 max-md:w-full max-md:bg-primary/5"
                    aria-label={
                      t("View") +
                      " " +
                      period(p, row) +
                      " " +
                      t("PayrollStatus_" + row.status)
                    }
                    onClick={() => p.setOpenRun(row._id)}
                  >
                    {t("View")}
                    <ChevronRight className="rtl:rotate-180" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </Ledger>
        )}
      </OverviewPanel>
    </div>
  );
}

function TeamList({
  p,
  onTeam,
  onIssue,
  onAdvances,
}: {
  p: Payroll;
  onTeam: () => void;
  onIssue: (id: string) => void;
  onAdvances: () => void;
}) {
  const { t } = p;
  if (!p.members?.length) return null;
  return (
    <OverviewPanel>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t("PayTeamNow")}</h2>
        <Button variant="ghost" onClick={onTeam}>
          {t("MonthlySalaries")}
          <ChevronRight className="rtl:rotate-180" />
        </Button>
      </div>
      <ul className="divide-y">
        {p.members.slice(0, 6).map((m) => {
          const debts = p.advances?.filter(
            (a) => a.userId === m.userId && a.status === "OUTSTANDING",
          );
          return (
            <li
              key={m.userId}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
            >
              <div className="flex min-w-0 items-center gap-3 font-medium">
                <span
                  aria-hidden
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-teal-500/10 font-semibold text-teal-800 dark:text-teal-200"
                >
                  {m.userName?.slice(0, 1)}
                </span>
                <bdi>{m.userName}</bdi>
              </div>
              <div className="text-sm">
                <p className="text-xs text-muted-foreground">
                  {t("MonthlySalary")}
                </p>
                {p.salaryByUser.has(m.userId) ? (
                  <Money p={p} value={p.salaryByUser.get(m.userId)} />
                ) : (
                  t(p.compensation ? "PayMissing" : "Loading")
                )}
              </div>
              {debts?.length ? (
                <button
                  type="button"
                  className="justify-self-start text-start text-sm font-medium text-amber-800 hover:underline dark:text-amber-300"
                  onClick={onAdvances}
                >
                  {t("PayBalance")} ·{" "}
                  {debts.length === 1 ? (
                    <Money
                      p={p}
                      minor
                      value={balanceMinor(debts[0])}
                      currency={debts[0].currency}
                    />
                  ) : (
                    debts.length + " " + t("PayAdvances")
                  )}
                </button>
              ) : (
                <span className="text-sm text-muted-foreground">
                  {t(debts ? "PayNoBalance" : "Loading")}
                </span>
              )}
              {p.canManage && (
                <Button
                  className="rounded-xl"
                  variant="outline"
                  size="sm"
                  disabled={p.uncertainAdvance || p.submittingAdvance}
                  onClick={() => onIssue(m.userId)}
                >
                  {t("RecordAdvance")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </OverviewPanel>
  );
}
