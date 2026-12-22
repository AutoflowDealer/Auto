"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import type { FunctionReturnType } from "convex/server";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { usePermissions } from "@/hooks/use-permissions";
import { formatExactMinorAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { CashSkeleton } from "./showroom/Frame";
import { showroomLinks } from "./showroom/links";

const BANK_PAGE_SIZE = 12;
type DashboardBank = FunctionReturnType<
  typeof api.dashboardLiquidity.bankInventory
>["page"][number];
type Liquidity = NonNullable<FunctionReturnType<typeof api.dashboardLiquidity.liquidity>>;
type Amount = (minor: number | null, currency: string) => ReactNode;

const line = "flex flex-wrap items-baseline justify-between gap-x-3 border-t border-(--show-cash-rule) py-2.5";
const pending = "h-4 w-16 animate-pulse rounded-full bg-(--show-cash-line) motion-reduce:animate-none";

function DashboardBankRows({
  orgId,
  asOf,
  banks,
  verifiedBalances,
  inactiveLabel,
  amount,
}: {
  orgId: Id<"organizations">;
  asOf: number;
  banks: DashboardBank[];
  verifiedBalances: ReadonlyMap<Id<"bankAccounts">, number>;
  inactiveLabel: string;
  amount: Amount;
}) {
  const bankIds = banks
    .filter((bank) => !verifiedBalances.has(bank.id))
    .map((bank) => bank.id);
  const extraBalances = useQuery(
    api.dashboardLiquidity.bankBalancesForPage,
    bankIds.length ? { orgId, asOf, bankIds } : "skip",
  );
  const balancesById = new Map(
    extraBalances?.map((bank) => [bank.id, bank.balanceMinor]),
  );
  return banks.map((bank) => (
    <li key={bank.id} className={line}>
      <span className="min-w-0 break-words ps-5">
        <bdi>{bank.name.trim()}</bdi>
        {!bank.active && (
          <span className="ms-2 text-sm text-(--show-cash-soft)">{inactiveLabel}</span>
        )}
      </span>
      <span className="ms-auto">
        {!verifiedBalances.has(bank.id) && extraBalances === undefined ? (
          <span className={`block ${pending}`} />
        ) : (
          amount(
            verifiedBalances.get(bank.id) ?? balancesById.get(bank.id) ?? null,
            bank.currency,
          )
        )}
      </span>
    </li>
  ));
}

/**
 * How the total splits between the cash box and the banks. Drawn only when both
 * sides are verified, in one currency and not negative; otherwise the figures
 * below stand alone rather than under a picture that would mislead.
 */
function SplitBar({ cash, bankTotals, cashAndBankTotals }: Pick<Liquidity, "cash" | "bankTotals" | "cashAndBankTotals">) {
  if (cashAndBankTotals?.length !== 1) return null;
  const [{ currency }] = cashAndBankTotals;
  const box = cash.find((row) => row.currency === currency)?.balanceMinor ?? null;
  const banks = bankTotals?.find((row) => row.currency === currency)?.balanceMinor ?? null;
  if (box === null || banks === null || box < 0 || banks < 0 || (box === 0 && banks === 0)) return null;
  return (
    <div aria-hidden data-split-bar className="mb-2 mt-3.5 flex h-3 gap-1">
      {box > 0 && <span className="min-w-2 rounded bg-(--show-cash-box)" style={{ flex: box }} />}
      {banks > 0 && <span className="min-w-2 rounded bg-(--show-cash-bank)" style={{ flex: banks }} />}
    </div>
  );
}

/**
 * How wide the longest total is, in ems: a character is at most 0.58em on
 * average. The totals' type size divides by it, so that they are as large as the
 * card allows and still keep to one line beside their currency (3rem).
 */
function totalWidth(rows: NonNullable<Liquidity["cashAndBankTotals"]>): CSSProperties {
  const lengths = rows.map(({ balanceMinor, currency }) =>
    balanceMinor == null ? 1 : formatExactMinorAmount(balanceMinor, currency, "fixed").length,
  );
  return { "--total-width": (Math.max(...lengths) * 0.58).toFixed(2) } as CSSProperties;
}

function CashLine({ label, swatch, rows, amount, unavailable }: {
  label: string;
  swatch: string;
  rows: Liquidity["bankTotals"];
  amount: Amount;
  unavailable: string;
}) {
  return (
    <dl className={`${line} first-of-type:border-t-0`}>
      <dt className="flex items-center gap-2.5">
        <span aria-hidden className={`size-2.5 shrink-0 rounded-[3px] ${swatch}`} />
        {label}
      </dt>
      <dd className="ms-auto text-end">
        {rows?.length
          ? rows.map((row) => <div key={row.currency}>{amount(row.balanceMinor, row.currency)}</div>)
          : unavailable}
      </dd>
    </dl>
  );
}

export function DashboardLiquidity({ orgId, canViewTransfers }: {
  orgId: Id<"organizations">;
  /** The transfers page asks for finance access; without it no link is offered. */
  canViewTransfers: boolean;
}) {
  const { t, locale } = useLanguage();
  const [asOf, setAsOf] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setAsOf(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  const banks = usePaginatedQuery(
    api.dashboardLiquidity.bankInventory,
    { orgId },
    { initialNumItems: BANK_PAGE_SIZE },
  );
  const data = useQuery(api.dashboardLiquidity.liquidity, { orgId, asOf });
  const { canManageFinance } = usePermissions();

  if (data === undefined) return <CashSkeleton />;
  if (data === null) return null;

  const byBank = new Map(
    data.banks?.map((bank) => [bank.id, bank.balanceMinor]),
  );
  const bankPages = Array.from(
    { length: Math.ceil((banks.results ?? []).length / BANK_PAGE_SIZE) },
    (_, index) => {
      const start = index * BANK_PAGE_SIZE;
      return banks.results.slice(start, start + BANK_PAGE_SIZE);
    },
  );
  const unavailable = t("FigureUnavailable");
  const amount: Amount = (minor, currency) =>
    !currency ? (
      <bdi>{unavailable}</bdi>
    ) : minor == null || !Number.isFinite(minor) ? (
      <bdi className="text-(--show-cash-soft)">
        {unavailable} · {moneyDisplayLabel(currency, locale)}
      </bdi>
    ) : (
      // Never a scrolling box: one too long for its line moves below its label, which the rows allow by wrapping.
      <bdi className="whitespace-nowrap font-medium">
        <bdi dir="ltr">{formatExactMinorAmount(minor, currency, "fixed")}</bdi>
        {"\u00a0"}
        <small className="text-[0.8em] font-normal text-(--show-cash-soft)">{moneyDisplayLabel(currency, locale)}</small>
      </bdi>
    );

  return (
    <section
      data-showroom-cash
      aria-labelledby="showroom-cash"
      className="@container flex min-w-0 flex-col rounded-[26px] bg-(--show-cash) px-6 py-6 text-white"
    >
      <h2 id="showroom-cash" className="font-medium text-(--show-cash-soft)">
        {t("ShowCash")}
      </h2>
      {data.cashAndBankTotals?.length ? (
        <ul
          className="text-[length:min(2.125rem,11.5cqi,(100cqi-3rem)/var(--total-width))] leading-snug [&_bdi]:font-semibold rtl:[&_bdi]:font-bold [&_small]:text-[length:min(1rem,1em)]"
          style={totalWidth(data.cashAndBankTotals)}
        >
          {data.cashAndBankTotals.map((row) => (
            <li key={row.currency}>{amount(row.balanceMinor, row.currency)}</li>
          ))}
        </ul>
      ) : (
        <p className="py-1 text-lg">{unavailable}</p>
      )}
      <SplitBar cash={data.cash} bankTotals={data.bankTotals} cashAndBankTotals={data.cashAndBankTotals} />
      <div className="mb-4">
        <CashLine label={t("ShowCashBox")} swatch="bg-(--show-cash-box)" rows={data.cash} amount={amount} unavailable={unavailable} />
        <CashLine label={t("ShowBanks")} swatch="bg-(--show-cash-bank)" rows={data.bankTotals} amount={amount} unavailable={unavailable} />
        {banks.status === "LoadingFirstPage" ? (
          <div aria-hidden className={line}>
            <span className={`ms-5 ${pending}`} />
            <span className={pending} />
          </div>
        ) : banks.results?.length ? (
          <ul>
            {bankPages.map((page) => (
              <DashboardBankRows
                key={page[0].id}
                orgId={orgId}
                asOf={asOf}
                banks={page}
                verifiedBalances={byBank}
                inactiveLabel={t("DashboardBankInactive")}
                amount={amount}
              />
            ))}
          </ul>
        ) : (
          banks.status === "Exhausted" && (
            <p className={`${line} text-(--show-cash-soft)`}>{t("DashboardNoBankAccounts")}</p>
          )
        )}
        {(banks.status === "CanLoadMore" || banks.status === "LoadingMore") && (
          <button
            type="button"
            className="min-h-11 w-full border-t border-(--show-cash-rule) text-start text-sm font-medium underline underline-offset-4"
            disabled={banks.status === "LoadingMore"}
            onClick={() => banks.loadMore(BANK_PAGE_SIZE)}
          >
            {t("DashboardLoadMoreBanks")}
          </button>
        )}
      </div>
      {canViewTransfers && (
        <Link
          prefetch={false}
          href={showroomLinks.transfers(orgId)}
          className="mt-auto flex min-h-11 items-center justify-center rounded-full border border-(--show-cash-line) px-4 text-center font-medium transition-colors hover:border-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {t(canManageFinance ? "ShowTransfer" : "ShowViewTransfers")}
        </Link>
      )}
    </section>
  );
}
