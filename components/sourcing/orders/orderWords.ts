/** What the page says about an order, an account or a figure, in either language. */
import { counted, dayAndMonth, type Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatExactMinorAmount, formatMoneyDisplay, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { lateness, openedAtOf, standingOf, totalsOf, type Account, type Amount, type Order, type OrderRow, type Row } from "./orderRows";

/** The reader's language, the present, the dealership's own currency and its clock. */
export type Said = Wording & Readonly<{ now: number; currency: string; timeZone: string }>;
export type Tone = "urgent" | "warning" | "good" | "quiet";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Keeps a figure or a stored name in its own direction inside a sentence. */
export const apart = (text: string) => `\u2068${text}\u2069`;

export function minorText({ t, locale }: Wording, minor: number | null, currency: string): string {
  const figure = minor === null ? "—" : formatExactMinorAmount(minor, currency);
  return figure === "—" ? t("OrdNoAmount") : apart(`${figure} ${moneyDisplayLabel(currency, locale)}`);
}

export const majorText = ({ locale }: Wording, amount: number, currency: string) => apart(formatMoneyDisplay(amount, currency, locale));

/** "1,000 JOD, 200 USD". Null when the total cannot be stated. */
export function totalText(said: Wording, amounts: readonly Amount[]): string | null {
  const totals = totalsOf(amounts);
  if (!totals || totals.length === 0) return null;
  return totals.map(({ minor, currency }) => minorText(said, minor, currency)).join(said.locale === "ar" ? "، " : ", ");
}

export const daysText = (said: Wording, days: number) => {
  const text = counted(said, "OrdDays", Math.max(0, days));
  return said.locale === "en" ? text.toLocaleLowerCase("en") : text;
};
export const daysSince = ({ now }: Pick<Said, "now">, at: number) => Math.floor((now - at) / DAY_MS);

/** The day on the dealership's calendar, with its year when that is not this one. */
export function dayText({ locale, now, timeZone }: Said, at: number): string {
  const yearOf = (when: number) => new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone }).format(when);
  const day = dayAndMonth(locale, at, timeZone);
  return apart(yearOf(at) === yearOf(now) ? day : `${day} ${yearOf(at)}`);
}

export const supplierOf = (named: { sourcedFromName: string | null }) => named.sourcedFromName?.trim() || null;
export const customerOf = (named: { customerName: string | null }) => named.customerName?.trim() || null;
/** The supplier's name, or the word for one whose name is not recorded. */
export const supplierText = (named: { sourcedFromName: string | null }, { t }: Pick<Wording, "t">) => supplierOf(named) ?? t("UnknownSupplier");

/** Who the car is for. A car held for someone whose name did not come is not a car for nobody. */
function orderCustomer(order: Order, { t }: Wording): string {
  const customer = customerOf(order);
  if (customer) return interpolate(t("OrdFor"), { customer: apart(customer) });
  return t(order.isHeld ? "OrdHeldNoName" : "OrdNoCustomer");
}

/** Why the account exists: a sale, stock bought on account, or a balance from before the system. */
function accountReason(account: Account, { t }: Wording): string {
  if (account.origin === "OPENING") return t("OrdOpening");
  if (!account.saleId) return t("OrdOnAccount");
  const customer = customerOf(account);
  return customer ? interpolate(t("OrdSoldTo"), { customer: apart(customer) }) : t("OrdSold");
}

/** "For Basel, from Tariq's Cars". */
export function aboutLine(row: Row, said: Wording): string {
  const { t, locale } = said;
  const supplier = supplierOf(row.kind === "order" ? row.order : row.account);
  const from = supplier ? interpolate(t("OrdFrom"), { supplier: apart(supplier) }) : t("OrdFromNoName");
  const whose = row.kind === "order" ? orderCustomer(row.order, said) : accountReason(row.account, said);
  return `${whose}${locale === "ar" ? "، " : ", "}${from}`;
}

const LATE_TONES = { late: "urgent", slow: "warning" } as const;

function orderStatus({ order, place }: OrderRow, t: Wording["t"]): { text: string; tone: Tone } {
  const text = t(`OrdSt_${place}${order.isHeld ? "Held" : ""}`);
  if (place === "here") return { text, tone: order.isHeld ? "good" : "quiet" };
  const late = lateness(order);
  return { text, tone: late ? LATE_TONES[late] : "quiet" };
}

const ACCOUNT_TONES: Record<Account["status"], Tone> = {
  PENDING: "urgent",
  DUE_ON_SALE: "urgent",
  PARTIALLY_PAID: "warning",
  DISPUTED: "warning",
  NOT_YET_DUE: "quiet",
  PAID: "good",
  CANCELLED: "quiet",
};

export function statusOf(row: Row, { t }: Pick<Said, "t">): { text: string; tone: Tone } {
  if (row.kind === "order") return orderStatus(row, t);
  const standing = standingOf(row.account);
  return { text: t(`OrdAcc_${standing}`), tone: ACCOUNT_TONES[standing] };
}

function accountNote(account: Account, said: Said): string | null {
  const { t } = said;
  if (account.status === "PAID") return account.paidAt ? dayText(said, account.paidAt) : null;
  if (account.status === "CANCELLED") return null;
  if (standingOf(account) === "NOT_YET_DUE") {
    return account.paymentDueDate ? `${t("OrdFactDue")} ${dayText(said, account.paymentDueDate)}` : null;
  }
  const openedAt = openedAtOf(account);
  return openedAt === null ? null : interpolate(t("OrdFactListedFor"), { time: daysText(said, daysSince(said, openedAt)) });
}

/** The line under the status: how long, or the day it was settled. */
export function statusNote(row: Row, said: Said): string | null {
  if (row.kind === "account") return accountNote(row.account, said);
  return row.place === "coming" ? interpolate(said.t("OrdFactListedFor"), { time: daysText(said, row.order.daysWaiting) }) : null;
}
