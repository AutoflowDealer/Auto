import { dayAndMonth, type Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateVehicleStatus } from "@/lib/i18n/statusLabels";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import type { Request } from "./approvalItems";
import type { Rest } from "./useApprovalReads";

/** How this dealership's requests are put into words. */
export type Say = Wording & Readonly<{ currency: string; timeZone: string }>;
/** A text and what fills its {places}, kept apart so that a stored name is never read as a mark. */
export type Said = Readonly<{ text: string; values: Readonly<Record<string, string>> }>;
type Fact = readonly [label: string, value: string];

/** The whole sentence as one string, where no markup can hold its values apart from the text's direction. */
export const plain = ({ text, values }: Said): string =>
  interpolate(
    text.replace(/[[\]]/g, ""),
    Object.fromEntries(Object.entries(values).map(([name, value]) => [name, `\u2068${value}\u2069`])),
  );

const money = ({ currency, locale }: Say, item: Request, amount: number) =>
  formatMoneyDisplay(amount, item.currency ?? currency, locale);

/** The names and figures a request's sentences may use. A missing figure is left out, never written as nothing. */
function valuesOf(say: Say, item: Request): Record<string, string> {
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

/** Which family of texts a request uses. */
function familyOf({ kind, requestType }: Request): string {
  if (kind === "VEHICLE_EDIT") return requestType === "CREATE" ? "VEHICLE_CREATE" : "VEHICLE_UPDATE";
  if (kind === "COLLECTION") return `COLLECTION_${requestType}`;
  return kind;
}

/** The text, or the one that does without a figure the request does not have. */
function saidWith(say: Say, name: string, values: Record<string, string>): Said {
  const text = say.t(name);
  const whole = [...text.matchAll(/\{(\w+)\}/g)].every(([, place]) => place in values);
  return { text: whole ? text : say.t(`${name}_BARE`), values };
}

function questionOf(say: Say, item: Request, values: Record<string, string>): Said {
  if (item.kind === "PAYROLL")
    return { text: say.t(item.requestType === "NEEDS_REAPPROVAL" ? "ApvAsk_PAYROLL_AGAIN" : "ApvAsk_PAYROLL"), values };
  if (item.kind !== "CASH_DRAWER") return saidWith(say, `ApvAsk_${familyOf(item)}`, values);
  const { difference } = item;
  if (difference === undefined) return { text: say.t("ApvAsk_CASH_DRAWER"), values };
  if (difference === 0) return { text: say.t("ApvAsk_CASH_DRAWER_EVEN"), values };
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

export function wordsOf(say: Say, item: Request): RequestWords {
  const { t } = say;
  const { kind } = item;
  const values = valuesOf(say, item);
  const family = familyOf(item);
  const deposit = kind === "DEPOSIT";
  const costs = kind === "NO_COSTS";
  const off = kind === "COLLECTION" ? "REFUND" : kind;
  return {
    kind: t(`ApvKind_${kind}`),
    question: questionOf(say, item, values),
    ok: plain(saidWith(say, `ApvOk_${family}`, values)),
    refuse: t(deposit ? "ApvRefuse_DEPOSIT" : "ApvRefuse"),
    yesTitle: t(deposit || costs ? "ApvIfConfirm" : "ApvIfYes"),
    yes: plain(saidWith(say, `ApvYes_${family}`, values)),
    noTitle: t(deposit ? "ApvIfNotArrived" : costs ? "ApvIfNotRight" : "ApvIfNo"),
    no: t(`ApvNo_${family}`),
    off: item.approvalBlocked ? { short: t(SWITCHED.has(kind) ? "ApvOff" : "ApvCannot"), why: t(`ApvOff_${off}`) } : null,
  };
}

/** The figures under a question: what the feed gave, then what the kind's own read adds. */
export function factsOf(say: Say, item: Request, rest: Rest): Fact[] {
  const { t, locale, timeZone } = say;
  const { kind } = item;
  const facts: Fact[] = [];
  const add = (label: string, value: string | undefined | null) => value && facts.push([t(label), value]);
  const sum = (label: string, amount: number | undefined) => amount !== undefined && facts.push([t(label), money(say, item, amount)]);
  const day = (label: string, at: number | undefined) => at !== undefined && facts.push([t(label), dayAndMonth(locale, at, timeZone)]);
  add("ApvBoxCustomer", item.customerName);
  add("ApvBoxCar", item.vehicleLabel);
  if (kind === "PROFIT") {
    add("ApvBoxVin", rest.price?.vehicleVin);
    sum("ApvBoxListPrice", rest.price?.listPrice ?? undefined);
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
      sum("ApvBoxCost", item.purchaseCost);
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
    sum(kind === "DEPOSIT" ? "ApvBoxDeposit" : "ApvBoxAmount", item.amount);
    day("ApvBoxNewDate", item.newDueDate);
    add("ApvBoxDeal", kind === "NO_COSTS" ? item.subject : undefined);
  }
  if (rest.refund) {
    add("ApvBoxHow", t(rest.refund.method === "CASH" ? "MethodCash" : "MethodBankTransfer"));
    add("ApvBoxCheque", rest.refund.sourceChequeLabel);
  }
  return facts;
}

const PLAIN_FIELDS = ["make", "model", "year", "trim", "vin", "mileage", "color", "fuelType", "transmission", "notes"];
const MONEY_FIELDS = ["sellingPrice", "purchasePrice", "sourceCost", "minimumProfit"];
const isBlank = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/**
 * What a car edit would change, against the car as it is saved now; for a car that is not there yet, its details.
 * The server already left out costs this person may not see.
 */
export function changesOf(say: Say, { payload, vehicle }: NonNullable<Rest["edit"]>, item: Request): Fact[] {
  const { t } = say;
  const before = (vehicle ?? {}) as Record<string, unknown>;
  const word = (field: string, value: unknown) => {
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
      const text = t(isBlank(before[field]) ? "ApvChangeSet" : "ApvChangeTo");
      facts.push([t(`ApvField_${field}`), plain({ text, values })]);
    } else others = true;
  }
  if (others) facts.push([t("ApvChangeOther"), t("ApvChangeChanged")]);
  return facts;
}
