/**
 * What the accounting front page says, worked out from its reads. The rules are in
 * docs/adr/2026-12-24-scrum1207-accounting-front-page.md: a figure is one a read returned, a part of a figure is
 * called a part, and nothing is said to be zero, ready or finished before the reads behind it answered in full.
 */
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import type { AccountingPart } from "../accountingParts";
import { supportedCurrencyScale } from "../AccountingTabShared";
import type { AccountingReads, ReadName } from "./useAccountingReads";

export type Figure = Readonly<{ amount: number; currency: string; scale?: number }>;
/** `unsure`: it answered, and says itself that the balance cannot be trusted. */
export type Money =
  | { state: "loading" | "unread" | "unsure" | "none" }
  | { state: "known"; figures: readonly Figure[]; atLeast: boolean };

const isWhole = (money: Money | null) => money === null || money.state === "none" || (money.state === "known" && !money.atLeast);

/** Null for someone who may not see it: no figure, and no gap for it. */
function customersMoney({ customers }: AccountingReads): Money | null {
  if (customers.state === "off") return null;
  if (customers.state !== "ready") return { state: customers.state === "loading" ? "loading" : "unread" };
  const { currency, owing } = customers.data;
  if (!owing) return null;
  // "At least nothing" is not a figure.
  if (owing.amount === 0) return { state: owing.complete ? "none" : "unread" };
  return { state: "known", figures: [{ amount: owing.amount, currency }], atLeast: !owing.complete };
}

function financeMoney({ finance }: AccountingReads): Money {
  if (finance.state !== "ready") return { state: finance.state === "loading" ? "loading" : "unread" };
  const figures = Object.entries(finance.data.byCurrency)
    .filter(([, total]) => total.outstandingMinor !== 0)
    .map(([currency, { outstandingMinor, scale }]) => ({ amount: outstandingMinor / 10 ** scale, currency, scale }));
  return figures.length > 0 ? { state: "known", figures, atLeast: false } : { state: "none" };
}

/**
 * The only addition on this page: balances of one currency, when every account is verified. Every account the query
 * returns counts: it already leaves out a deleted one that holds nothing.
 */
function banksMoney({ banks }: AccountingReads): Money {
  if (banks.state !== "ready") return { state: banks.state === "loading" ? "loading" : "unread" };
  if (banks.data.length === 0) return { state: "none" };
  const totals = new Map<string, number>();
  for (const { status, balanceMinor, currency } of banks.data) {
    if (status !== "OK" || balanceMinor === null || currency === null) return { state: "unsure" };
    totals.set(currency, (totals.get(currency) ?? 0) + balanceMinor);
  }
  const figures: Figure[] = [];
  for (const [currency, minor] of totals) {
    const scale = supportedCurrencyScale(currency);
    if (scale === null || !Number.isSafeInteger(minor)) return { state: "unsure" };
    figures.push({ amount: minor / 10 ** scale, currency, scale });
  }
  return { state: "known", figures, atLeast: false };
}

export type Row = Readonly<{
  id: string;
  title: string;
  detail: string;
  part: AccountingPart;
  action: string;
  /** How many papers to draw beside it. */
  papers?: Readonly<{ count: number; tone: "accent" | "idle" }>;
}>;

/** What is said on a door. `late` when it needs a look. */
export type DoorLine = Readonly<{ text: string; late?: boolean }>;

export function accountingView(reads: AccountingReads, wording: Wording, managesFinance: boolean) {
  const { t, locale } = wording;
  const customers = customersMoney(reads);
  const finance = financeMoney(reads);
  const banks = banksMoney(reads);
  const { waiting, collections, setup, failed } = reads;

  const money = ({ amount, currency, scale }: Figure) => formatMoneyDisplay(amount, currency, locale, scale);
  const together = (texts: readonly string[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(texts);
  const amounts = (figures: readonly Figure[]) => together(figures.map(money));
  const atLeast = (amount: string) => interpolate(t("BooksAtLeast"), { amount });
  const orMore = (family: string, count: number, more: boolean) =>
    more ? interpolate(t(`${family}More`), { n: count }) : counted(wording, family, count);

  /** Whole sentences only, and only about what was asked for. */
  function say(family: string, name: string, owed: Money | null): { text: string; values: Record<string, string> } | null {
    if (owed === null || owed.state === "loading") return null;
    if (owed.state === "known")
      return { text: t(owed.atLeast ? `${family}Least` : family), values: { [name]: amounts(owed.figures) } };
    return { text: t(owed.state === "none" ? `${family}None` : `${family}Unread`), values: {} };
  }
  const said =
    customers?.state === "unread" && finance.state === "unread"
      ? [{ text: t("BooksOwedUnread"), values: {} }]
      : [say("BooksCustomersOwe", "customers", customers), say("BooksFinanceOwe", "finance", finance)].filter((part) => part !== null);

  const chartReady = setup.state === "ready" ? setup.data.chartInitialized && setup.data.systemAccountsValid : null;
  const monthOpen = setup.state === "ready" ? setup.data.currentOpenPeriod !== null : null;
  const cheques = collections.state === "ready" ? { count: collections.data.upcomingChequeCount, more: collections.data.incomplete.upcomingCheques } : null;
  const requests = waiting.state === "ready" ? { count: waiting.data.count, more: waiting.data.more || waiting.data.unread } : null;
  // A retired entry stays in this list for good, and nobody can do anything about it: the server says so in `retryable`.
  const lost = failed.state === "ready" ? { count: failed.data.page.filter(({ retryable }) => retryable).length, more: !failed.data.isDone } : null;
  const queued = setup.state === "ready" ? { count: setup.data.pendingEvents.length, more: setup.data.hasMorePendingEvents } : null;
  const owing = customers !== null && reads.customers.state === "ready" ? reads.customers.data.owing : undefined;
  const late = owing && owing.late > 0 && reads.customers.state === "ready" ? { amount: owing.late, currency: reads.customers.data.currency } : null;

  // What is broken, then money that is late, then what is coming, then what moves on by itself.
  const rows: Row[] = [];
  if (chartReady === false)
    rows.push({
      id: "chart",
      title: t("BooksTodoChart"),
      detail: t("BooksTodoChartWhy"),
      part: "setup",
      action: t(managesFinance ? "BooksTodoChartDo" : "BooksTodoChartLook"),
    });
  if (monthOpen === false)
    rows.push({
      id: "period",
      title: t("BooksTodoPeriod"),
      detail: t("BooksTodoPeriodWhy"),
      part: "close",
      action: t(managesFinance ? "BooksTodoPeriodDo" : "BooksTodoPeriodLook"),
    });
  if (lost && lost.count > 0)
    rows.push({
      id: "failed",
      title: orMore("BooksTodoFailed", lost.count, lost.more),
      detail: t("BooksTodoFailedWhy"),
      part: "close",
      action: t("BooksTodoFailedDo"),
      papers: { count: lost.count, tone: "accent" },
    });
  if (late)
    rows.push({
      id: "late",
      title: interpolate(t(owing?.complete ? "BooksTodoLate" : "BooksTodoLateLeast"), { amount: money(late) }),
      detail: t("BooksTodoLateWhy"),
      part: "dues",
      action: t("BooksTodoLateDo"),
    });
  if (cheques && cheques.count > 0)
    rows.push({
      id: "cheques",
      title: orMore("BooksTodoCheques", cheques.count, cheques.more),
      detail: t("BooksTodoChequesWhy"),
      part: "cheques",
      action: t("BooksTodoChequesDo"),
      papers: { count: cheques.count, tone: "idle" },
    });
  if (queued && queued.count > 0)
    rows.push({
      id: "pending",
      title: orMore("BooksTodoPending", queued.count, queued.more),
      detail: t("BooksTodoPendingWhy"),
      part: "close",
      action: t("BooksTodoPendingDo"),
      papers: { count: queued.count, tone: "idle" },
    });

  /** Reads that failed, and those that stopped early having found nothing: neither says "none". */
  const names = Object.keys(reads) as ReadName[];
  const cutShort: Partial<Record<ReadName, boolean>> = {
    waiting: requests?.more && requests.count === 0,
    collections: cheques?.more && cheques.count === 0,
    failed: lost?.more && lost.count === 0,
  };
  const notChecked = names.filter((name) => reads[name].state === "failed" || cutShort[name]);
  const loading = names.some((name) => reads[name].state === "loading");
  const figuresWhole = isWhole(customers) && isWhole(finance) && isWhole(banks);
  const settled = !loading && notChecked.length === 0;

  const nothingRecorded =
    settled &&
    [customers, finance, banks].every((one) => one === null || one.state === "none") &&
    collections.state === "ready" &&
    collections.data.totalOutstanding === 0 &&
    !collections.data.incomplete.receivables &&
    cheques?.count === 0 &&
    requests?.count === 0 &&
    queued?.count === 0 &&
    (failed.state !== "ready" || failed.data.page.length === 0) &&
    setup.state === "ready" &&
    setup.data.recentPeriods.length === 0;

  const owed = (one: Money | null): DoorLine | undefined => {
    if (one?.state === "none") return { text: t("BooksNothing") };
    if (one?.state !== "known") return undefined;
    return { text: one.atLeast ? atLeast(amounts(one.figures)) : amounts(one.figures) };
  };
  const dues = owed(customers);
  const lateText = late && (owing?.complete ? money(late) : atLeast(money(late)));
  const chequeLine = (): DoorLine | undefined => {
    if (!cheques || (cheques.count === 0 && cheques.more)) return undefined;
    return { text: cheques.count === 0 ? t("BooksDoorNoCheques") : orMore("BooksTodoCheques", cheques.count, cheques.more) };
  };
  const setupLine = (): DoorLine | undefined => {
    if (chartReady === null) return undefined;
    return chartReady ? { text: t("BooksDoorSetup") } : { text: t("BooksTodoChart"), late: true };
  };
  const doors: Partial<Record<AccountingPart, DoorLine>> = {
    dues: dues && lateText ? { text: interpolate(t("BooksDoorLate"), { amount: dues.text, late: lateText }), late: true } : dues,
    "finance-dues": owed(finance),
    cheques: chequeLine(),
    close: monthOpen === false ? { text: t("BooksTodoPeriod"), late: true } : undefined,
    setup: setupLine(),
  };

  return {
    customers,
    finance,
    banks,
    sentence: said.length > 0 ? said.map(({ text }) => text).join(" ") : t("BooksReading"),
    values: Object.assign({}, ...said.map(({ values }) => values)) as Record<string, string>,
    requests: requests && requests.count > 0 ? orMore("BooksWaiting", requests.count, requests.more) : null,
    calm: settled && figuresWhole && requests?.count === 0 && rows.length === 0,
    rows,
    /** The rows' own reads are not all in yet, so more may come. */
    rowsLoading: [reads.customers, collections, setup, failed].some(({ state }) => state === "loading"),
    notChecked,
    notCheckedText: interpolate(t("BooksNotChecked"), { things: together(notChecked.map((name) => t(`BooksThing_${name}`))) }),
    isNew: chartReady === false && nothingRecorded,
    doors,
  };
}

export type AccountingView = ReturnType<typeof accountingView>;
