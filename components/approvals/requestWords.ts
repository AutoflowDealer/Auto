import { dayAndMonth, type Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateVehicleStatus, translateWebsiteCondition } from "@/lib/i18n/statusLabels";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import type { Decided, Kind, Read, Request } from "./approvalItems";
import type { Rest } from "./useApprovalReads";

/** A request that waits, or one from the history, which has an `outcome`. */
export type Told = Request | Decided;

/** How this dealership's requests are put into words. `ownCurrency` is missing until its settings are here. */
export type Say = Wording & Readonly<{ currency: string; ownCurrency?: string; timeZone: string }>;
/** A text and what fills its {places}, kept apart so that a stored name is never read as a mark. */
export type Said = Readonly<{ text: string; values: Readonly<Record<string, string>> }>;
type Fact = readonly [label: string, value: string];

/** The whole sentence as one string, where no markup can hold its values apart from the text's direction. */
export const plain = ({ text, values }: Said): string =>
  interpolate(
    text.replace(/[[\]]/g, ""),
    Object.fromEntries(Object.entries(values).map(([name, value]) => [name, `\u2068${value}\u2069`])),
  );

export const kindsNamed = ({ t, locale }: Say, kinds: readonly Kind[]): string =>
  new Intl.ListFormat(locale, { type: "conjunction" }).format(kinds.map((kind) => t(`ApvKind_${kind}`)));

const money = ({ currency, locale }: Say, item: Told, amount: number) =>
  formatMoneyDisplay(amount, item.currency ?? currency, locale);

/** The names and figures a request's sentences may use. A missing figure is left out, never written as nothing. */
function valuesOf(say: Say, item: Told): Record<string, string> {
  const { t, locale, timeZone } = say;
  const car = item.vehicleLabel?.trim();
  const date = item.newDueDate ?? item.promisedDate;
  return {
    car: car ? interpolate(t("ApvTheCarNamed"), { car }) : t("ApvTheCar"),
    customer: item.customerName?.trim() || t("ApvTheCustomer"),
    ...(item.subject ? { deal: item.subject, month: item.subject } : {}),
    ...(item.amount === undefined ? {} : { amount: money(say, item, item.amount) }),
    ...(date === undefined ? {} : { date: dayAndMonth(locale, date, timeZone) }),
    ...(item.requestType ? { status: translateVehicleStatus(item.requestType, t) } : {}),
  };
}

const COLLECTIONS = ["REFUND", "RESCHEDULE", "CANCEL_RECEIVABLE"];

/** Which family of texts a request uses. */
function familyOf({ kind, requestType }: Told): string {
  if (kind === "VEHICLE_EDIT") return requestType === "CREATE" ? "VEHICLE_CREATE" : "VEHICLE_UPDATE";
  if (kind === "COLLECTION") return `COLLECTION_${COLLECTIONS.includes(requestType ?? "") ? requestType : "OTHER"}`;
  return kind;
}

/** The text, or the one that does without a figure the request does not have. */
function saidWith(say: Say, name: string, values: Record<string, string>): Said {
  const text = say.t(name);
  const whole = [...text.matchAll(/\{(\w+)\}/g)].every(([, place]) => place in values);
  return { text: whole ? text : say.t(`${name}_BARE`), values };
}

/** What was asked. The questions that say a request waits have other words once it was answered. */
export function questionOf(say: Say, item: Told): Said {
  const values = valuesOf(say, item);
  const past = "outcome" in item;
  if (item.kind === "PAYROLL") {
    const again = item.requestType === "NEEDS_REAPPROVAL" ? "ApvAsk_PAYROLL_AGAIN" : "ApvAsk_PAYROLL";
    return { text: say.t(past ? "ApvPast_PAYROLL" : again), values };
  }
  if (item.kind === "MANUAL_JOURNAL" && past) return saidWith(say, "ApvPast_MANUAL_JOURNAL", values);
  if (item.kind !== "CASH_DRAWER") return saidWith(say, `ApvAsk_${familyOf(item)}`, values);
  const { difference } = item;
  if (difference === undefined) return { text: say.t(past ? "ApvPast_CASH_DRAWER" : "ApvAsk_CASH_DRAWER"), values };
  if (difference === 0) return { text: say.t(past ? "ApvPast_CASH_DRAWER_EVEN" : "ApvAsk_CASH_DRAWER_EVEN"), values };
  const amount = money(say, item, Math.abs(difference));
  return { text: say.t(difference < 0 ? "ApvAsk_CASH_DRAWER_SHORT" : "ApvAsk_CASH_DRAWER_OVER"), values: { ...values, amount } };
}

/** Off for everybody until a switch is turned on, and not because of the request itself. */
const SWITCHED: ReadonlySet<Request["kind"]> = new Set(["REFUND", "COLLECTION", "CASH_BALANCE"]);

export type RequestWords = Readonly<{
  kind: string;
  question: Said;
  ok: string;
  refuse: string;
  yesTitle: string;
  yes: string;
  noTitle: string;
  no: string;
  /** Why it cannot be approved now, with a short form for a row. */
  off: Readonly<{ short: string; why: string }> | null;
}>;

/** Only the car's own id says that it is still there; a new car has none yet. */
const carIsGone = ({ kind, requestType, vehicleId }: Request, edit: Rest["edit"]) =>
  kind === "VEHICLE_STATUS" || (kind === "VEHICLE_EDIT" && requestType !== "CREATE")
    ? !vehicleId || (edit !== undefined && (edit.vehicle === null || edit.vehicle.isDeleted === true))
    : false;

/**
 * Why approval is closed, as far as the data already here can tell; the server may still refuse for a reason
 * only it knows. A request whose details could not be read is not approved unseen.
 */
function offOf(say: Say, item: Request, rest: Read<Rest> | undefined): RequestWords["off"] {
  const { t, ownCurrency } = say;
  const { kind, currency } = item;
  if (item.approvalBlocked) {
    if (kind === "PROFIT" && item.ownPriceRequest) {
      return { short: t("ApvCannot"), why: t("ServerError_PRICE_APPROVAL_REQUIRES_OTHER") };
    }
    const why = t(`ApvOff_${kind === "COLLECTION" ? "REFUND" : kind}`);
    // `t` returns the key itself when a text does not exist.
    return { short: t(SWITCHED.has(kind) ? "ApvOff" : "ApvCannot"), why: why.startsWith("ApvOff_") ? t("ApvOffOther") : why };
  }
  const closed = (why: string) => ({ short: t("ApvCannot"), why });
  if (carIsGone(item, rest?.state === "ready" ? rest.data.edit : undefined)) return closed(t("ApvOffCarGone"));
  if (kind === "DEPOSIT" && currency && ownCurrency && currency !== ownCurrency)
    return closed(interpolate(t("ApvOffCurrency"), { asked: currency, own: ownCurrency }));
  return rest?.state === "failed" ? closed(t("ApvRestNeeded")) : null;
}

/** `rest` is what `useRest` gave, where the request is open; a closed row does without it. */
export function wordsOf(say: Say, item: Request, rest?: Read<Rest>): RequestWords {
  const { t } = say;
  const { kind } = item;
  const values = valuesOf(say, item);
  const family = familyOf(item);
  const deposit = kind === "DEPOSIT";
  const costs = kind === "NO_COSTS";
  // An old price request was saved without its price, and approving it never permits a sale.
  const yes = kind === "PROFIT" && item.amount === undefined ? "ApvYes_PROFIT_BARE" : `ApvYes_${family}`;
  return {
    kind: t(`ApvKind_${kind}`),
    question: questionOf(say, item),
    ok: plain(saidWith(say, `ApvOk_${family}`, values)),
    refuse: t(deposit ? "ApvRefuse_DEPOSIT" : "ApvRefuse"),
    yesTitle: t(deposit || costs ? "ApvIfConfirm" : "ApvIfYes"),
    yes: plain(saidWith(say, yes, values)),
    noTitle: t(deposit ? "ApvIfNotArrived" : costs ? "ApvIfNotRight" : "ApvIfNo"),
    no: t(`ApvNo_${family}`),
    off: offOf(say, item, rest),
  };
}

/** The figures under a question: what the feed gave, then what the kind's own read adds. */
export function factsOf(say: Say, item: Told, rest: Rest): Fact[] {
  const { t, locale, timeZone } = say;
  const { kind } = item;
  const facts: Fact[] = [];
  const add = (label: string, value: string | undefined | null) => value && facts.push([t(label), value]);
  const sum = (label: string, amount: number | undefined) => amount !== undefined && facts.push([t(label), money(say, item, amount)]);
  const day = (label: string, at: number | undefined) => at !== undefined && facts.push([t(label), dayAndMonth(locale, at, timeZone)]);
  add("ApvBoxCustomer", item.customerName);
  add("ApvBoxCar", item.vehicleLabel);
  if (kind === "PROFIT") {
    if (item.cashPrice) add("ApvBoxHow", t("MethodCash") + " · " + item.id.slice(-8));
    add("ApvBoxVin", rest.price?.vehicleVin);
    if (!item.withheld?.includes("PROFIT")) sum("ApvBoxListPrice", rest.price?.listPrice ?? undefined);
    sum("ApvBoxAskedPrice", item.amount);
    sum("ApvBoxAboveList", item.requestedProfit);
    sum("ApvBoxLowestAbove", item.minimumProfit);
  } else if (kind === "CASH_BALANCE") {
    sum("ApvBoxCarPrice", item.invoiceAmount);
    sum("ApvBoxPaid", item.paidAmount);
    sum("ApvBoxLeft", item.amount);
    day("ApvBoxPromised", item.promisedDate);
  } else if (kind === "VEHICLE_EDIT") {
    // `changesOf` has these beside what they replace, once the whole request is here.
    if (!rest.edit) {
      sum("ApvBoxPrice", item.amount);
      sum("outcome" in item ? "ApvPastBoxCost" : "ApvBoxCost", item.purchaseCost);
      sum("ApvBoxLowestProfit", item.minimumProfit);
      add("ApvField_notes", item.reason);
    }
  } else if (kind === "VEHICLE_STATUS") {
    add("ApvBoxStatus", translateVehicleStatus(item.requestType, t));
  } else if (kind === "CASH_DRAWER") {
    day("ApvBoxDay", item.businessDate);
    sum("ApvBoxExpected", item.expectedCash);
    sum("ApvBoxCounted", item.countedCash);
    sum("ApvBoxDifference", item.difference);
  } else {
    // Payments since then change what is still owed, and no read gives that amount.
    const cancels = kind === "COLLECTION" && item.requestType === "CANCEL_RECEIVABLE";
    sum(kind === "DEPOSIT" ? "ApvBoxDeposit" : cancels ? "ApvBoxAmountThen" : "ApvBoxAmount", item.amount);
    day("ApvBoxNewDate", item.newDueDate);
    add("ApvBoxDeal", kind === "NO_COSTS" ? item.subject : undefined);
  }
  if (rest.refund) {
    add("ApvBoxHow", t(rest.refund.method === "CASH" ? "MethodCash" : "MethodBankTransfer"));
    add("ApvBoxCheque", rest.refund.sourceChequeLabel);
  }
  return facts;
}

const PLAIN_FIELDS = ["websiteCondition", "make", "model", "year", "trim", "vin", "mileage", "color", "fuelType", "transmission", "notes"];
const MONEY_FIELDS = ["sellingPrice", "purchasePrice", "sourceCost", "minimumProfit"];
const isBlank = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/**
 * What a car edit would change, against the car as it is saved now; for a car that is not there yet, its details.
 * The server already left out costs this person may not see.
 */
export function changesOf(say: Say, { payload, vehicle }: NonNullable<Rest["edit"]>, item: Told): Fact[] {
  const { t } = say;
  const before = (vehicle ?? {}) as Record<string, unknown>;
  const word = (field: string, value: unknown) => {
    if (field === "websiteCondition") return translateWebsiteCondition(value, t);
    if (isBlank(value)) return t("ApvChangeEmpty");
    if (field === "status") return translateVehicleStatus(String(value), t);
    return MONEY_FIELDS.includes(field) ? money(say, item, Number(value)) : String(value);
  };
  const facts: Fact[] = [];
  let others = false;
  for (const [field, value] of Object.entries(payload)) {
    if ((isBlank(value) && isBlank(before[field])) || JSON.stringify(value) === JSON.stringify(before[field])) continue;
    const named = field === "status" || PLAIN_FIELDS.includes(field) || MONEY_FIELDS.includes(field);
    if (!vehicle) {
      if (named) facts.push([t(`ApvField_${field}`), word(field, value)]);
    } else if (field === "imageIds") facts.push([t("ApvField_imageIds"), t("ApvChangeChanged")]);
    else if (named) {
      const values = { before: word(field, before[field]), after: word(field, value) };
      const text = t(field !== "websiteCondition" && isBlank(before[field]) ? "ApvChangeSet" : "ApvChangeTo");
      facts.push([t(`ApvField_${field}`), plain({ text, values })]);
    } else others = true;
  }
  if (others) facts.push([t("ApvChangeOther"), t("ApvChangeChanged")]);
  return facts;
}
