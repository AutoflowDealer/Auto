import { carName, counted, dayAndMonth } from "@/components/dashboard/showroom/wording";
import { needsOwnershipDecision } from "@/components/vehicles/ApprovalOwnershipChooser";
import { translateWebsiteCondition } from "@/lib/i18n/statusLabels";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyAmount, formatMoneyDisplay } from "@/lib/moneyDisplay";
import { isOnOrder, isOver, missingOn, type Fact, type LotCar, type LotCounts } from "./lotView";
import type { EditRequest, LotAccess, LotSaid, StatusRequest } from "./useLotReads";

/** A stored name keeps its own direction inside a sentence of the other language. */
export const isolated = (name: string) => `\u2068${name}\u2069`;
/** Without a known currency it is the number alone, with every decimal that a currency here can have. */
export const money = ({ currency, locale }: LotSaid, amount: number) =>
  isolated(currency ? formatMoneyDisplay(amount, currency, locale) : formatMoneyAmount(amount, "", 3));
type Named = Parameters<typeof carName>[0];
export const carText = ({ t }: LotSaid, car: Named, form: "short" | "sentence" | "full" = "full") => isolated(carName(car, t, form));

export function stateWord({ t }: LotSaid, status: string): string {
  const key = `LotState_${status}`;
  const word = t(key);
  return word === key ? t("Unknown") : word;
}

/** Joined for reading aloud and for the eye alike. */
const listed = ({ locale }: LotSaid, parts: readonly string[]) => parts.join(locale === "ar" ? "، " : ", ");

/** A line about a car, and whether it says that something could not be checked. */
export type Line = Readonly<{ text: string; unsure?: boolean }>;

/** Since when the car is here. A car that was only typed in says so: that is not the day it arrived. */
export function ageLine(said: LotSaid, car: LotCar, fact: Fact): Line | null {
  const { t } = said;
  if (isOver(car) || fact.state === "loading") return null;
  if (fact.state === "unknown") return { text: t("LotDaysUnknown"), unsure: true };
  const { stock } = fact.facts;
  if (stock) return { text: counted(said, stock.basis === "ARRIVED" ? "LotHere" : "LotEntered", stock.days) };
  return isOnOrder(car) ? { text: t("LotNotHere") } : { text: t("LotDaysUnknown"), unsure: true };
}

/** The price before this one. A change the server could not read is not the same as no change. */
export function priceLine(said: LotSaid, fact: Fact): Line | null {
  if (fact.state !== "known") return null;
  const { lastPriceChange: last } = fact.facts;
  if (last === "UNKNOWN") return { text: said.t("LotPriceUnknown"), unsure: true };
  if (!last) return null;
  const date = dayAndMonth(said.locale, last.at, said.timeZone, "short");
  return { text: interpolate(said.t("LotPriceWas"), { price: money(said, last.from), date }) };
}

/** What was asked for on this car and by whom. */
export function waitingLines(said: LotSaid, car: LotCar, fact: Fact): Line[] {
  const { t } = said;
  if (fact.state !== "known") {
    // The list itself knows of a status request, even while nobody can say whose it is.
    if (!car.pendingStatusRequest) return [];
    return [{ text: interpolate(t("LotWaitStatus"), { who: t("LotSomeone"), status: stateWord(said, car.pendingStatusRequest) }) }];
  }
  return fact.facts.waiting.map((one) => {
    const who = one.requestedByName ? isolated(one.requestedByName) : t("LotSomeone");
    const mine = one.mine ? "Mine" : "";
    if (one.kind === "STATUS" && one.requestedStatus)
      return { text: interpolate(t(`LotWaitStatus${mine}`), { who, status: stateWord(said, one.requestedStatus) }) };
    if (one.kind === "EDIT" && one.requestedPrice != null)
      return { text: interpolate(t(`LotWaitPrice${mine}`), { who, price: money(said, one.requestedPrice) }) };
    return { text: interpolate(t(`LotWaitEdit${mine}`), { who }) };
  });
}

export function missingLine(said: LotSaid, car: LotCar, canViewCost: boolean): string | null {
  const things = missingOn(car, canViewCost).map((key) => said.t(key));
  return things.length > 0 ? interpolate(said.t("LotMissing"), { things: listed(said, things) }) : null;
}

export type Headline = Readonly<{ sentence: string; turn?: string; calm?: boolean; unsure?: string }>;

/** The page's first sentence, from the server's count over the whole lot. */
export function lotHeadline(
  said: LotSaid,
  counts: LotCounts,
  { nothingAtAll, requestsWait, mayChange }: Readonly<{
    /** The whole list was read and holds no car, not even a sold one. */
    nothingAtAll: boolean;
    /** Requests wait for this person, or could not be checked. They come first, over this panel. */
    requestsWait: boolean;
    mayChange: boolean;
  }>,
): Headline {
  const { t } = said;
  const { inStock, longInStock, longInStockDays: days, complete } = counts;
  const unsure = complete ? undefined : t("LotNotAllCounted");
  if (inStock === 0 && complete) return { sentence: t(nothingAtAll ? "LotEmpty" : "LotEmptyNow") };
  const many = counted(said, "LotCars", inStock);
  const cars = complete ? many : interpolate(t("LotAtLeast"), { cars: many });
  if (longInStock === 0) {
    if (!complete) return { sentence: interpolate(t("LotHaveOnly"), { cars }), unsure };
    const sentence = counted(said, "LotHaveYoung", inStock, { cars, days });
    return requestsWait ? { sentence } : { sentence, calm: true, turn: t("LotTurnCalm") };
  }
  const family = complete ? (longInStock === inStock ? "LotOldAll" : "LotOld") : "LotOldSome";
  const old = counted(said, family, longInStock, { days });
  return {
    sentence: interpolate(t("LotHave"), { cars, old }),
    unsure,
    turn: requestsWait ? undefined : t(mayChange ? "LotTurnOld" : "LotTurnOthers"),
  };
}

export type RequestText = Readonly<{ line: string; about: readonly string[] }>;

const whoAsked = ({ t }: LotSaid, user: { name?: string; email?: string } | null | undefined) =>
  user?.name || user?.email ? isolated(user.name || user.email || "") : t("LotSomeone");

export function statusRequestText(said: LotSaid, request: StatusRequest): RequestText {
  const { t } = said;
  const now = request.vehicle?.currentStatus;
  return {
    line: interpolate(t("LotAskStatus"), {
      who: whoAsked(said, request.user),
      car: carText(said, request.vehicle, "sentence"),
      status: stateWord(said, request.requestedStatus),
    }),
    about: now ? [interpolate(t("LotStatusNow"), { status: stateWord(said, now) })] : [],
  };
}

export const createNeedsOwner = (request: EditRequest) => request.type === "CREATE" && needsOwnershipDecision(request.payload);

type Payload = EditRequest["payload"];
const FIELD_NAMES: Partial<Record<keyof Payload, string>> = {
  make: "LotFieldName", model: "LotFieldName", year: "LotFieldName", trim: "LotFieldName",
  vin: "LotFieldVin", color: "LotFieldColour", mileage: "LotFieldMileage", notes: "LotFieldNotes", imageIds: "LotFieldPhotos",
};
/** The server leaves these out for someone who may not see them. They are not named to that person either. */
const COST_FIELDS = new Set<string>(["purchasePrice", "minimumProfit", "sourceCost", "purchasePaymentMethod", "bankAccountId"]);
const isBlank = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/** What an edit would change on the car, in words. The new price and status are said with their value. */
export function changedFields(said: LotSaid, request: EditRequest, access: Pick<LotAccess, "cost">): string[] {
  const { t } = said;
  const { payload, vehicle } = request;
  if (!vehicle) return [];
  const before = vehicle as Record<string, unknown>;
  const names = new Set<string>();
  for (const [field, value] of Object.entries(payload)) {
    if (isBlank(value) && isBlank(before[field])) continue;
    if (JSON.stringify(value) === JSON.stringify(before[field])) continue;
    if (field === "sellingPrice" && typeof value === "number") names.add(interpolate(t("LotFieldPrice"), { price: money(said, value) }));
    else if (field === "status" && typeof value === "string") names.add(interpolate(t("LotFieldStatus"), { status: stateWord(said, value) }));
    else if (field === "websiteCondition") {
      names.add(interpolate(t("LotFieldWebsiteCondition"), {
        before: translateWebsiteCondition(before[field], t),
        after: translateWebsiteCondition(value, t),
      }));
    } else if (!COST_FIELDS.has(field)) names.add(t(FIELD_NAMES[field as keyof Payload] ?? "LotFieldOther"));
    else if (access.cost) names.add(t("LotMissingCost"));
  }
  return [...names];
}

export function editRequestText(said: LotSaid, request: EditRequest, access: Pick<LotAccess, "cost">): RequestText {
  const { t } = said;
  const { payload, vehicle, type } = request;
  const who = whoAsked(said, request.user);
  if (type === "CREATE") {
    const { make = "", model = "", year } = payload;
    const name = [make, model, year].filter(Boolean).join(" ") || t("UnknownVehicle");
    return {
      line: interpolate(t("LotAskCreate"), { who, car: isolated(name) }),
      about: [
        t(createNeedsOwner(request) ? "LotNeedsOwner" : "LotCheckFirst"),
        ...(payload.websiteCondition ? [t("ApvField_websiteCondition") + ": " + translateWebsiteCondition(payload.websiteCondition, t)] : []),
        ...(payload.sellingPrice ? [interpolate(t("LotFieldPrice"), { price: money(said, payload.sellingPrice) })] : []),
      ],
    };
  }
  const car = carText(said, vehicle, "sentence");
  const asked = payload.sellingPrice;
  if (vehicle && asked != null && asked !== vehicle.sellingPrice) {
    // An approval applies the whole request, so what comes along with the price is said too.
    const { sellingPrice: _price,...rest } = payload;
    const others = changedFields(said, { ...request, payload: rest }, access);
    return {
      line: interpolate(t(asked < vehicle.sellingPrice ? "LotAskLower" : "LotAskRaise"), { who, car, price: money(said, asked) }),
      about: [
        interpolate(t("LotPriceNow"), { price: money(said, vehicle.sellingPrice) }),
        ...(others.length > 0 ? [interpolate(t("LotAlsoChanges"), { fields: listed(said, others) })] : []),
      ],
    };
  }
  const fields = changedFields(said, request, access);
  return {
    line: interpolate(t("LotAskEdit"), { who, car }),
    about: fields.length > 0 ? [interpolate(t("LotChanges"), { fields: listed(said, fields) })] : [],
  };
}
