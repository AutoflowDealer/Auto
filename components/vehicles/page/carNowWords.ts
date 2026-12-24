import { counted } from "@/components/dashboard/showroom/wording";
import { daysHere } from "@/components/vehicles/list/lotView";
import { isolated, waitingLines, type Line } from "@/components/vehicles/list/lotWords";
import { LONG_DAYS } from "@/components/vehicles/list/useLotQueue";
import { interpolate } from "@/lib/i18n/interpolate";
import { customerText, dateText, dealLink, holdOf, isOpenOrder, live, ready, saleOf, type CarPageProps } from "./carPage";

/** The one thing to do next. The component turns each into a link or a button. */
export type NowStep =
  | { kind: "link"; words: string; href: string }
  | { kind: "print"; saleId: string }
  | { kind: "edit" | "status"; words: string }
  | { kind: "hold"; words: string };

export type Now = Readonly<{
  sentence: string;
  values?: Readonly<Record<string, string>>;
  turn?: string;
  calm?: boolean;
  lines: readonly Line[];
  steps: readonly NowStep[];
}>;

type Props = Omit<CarPageProps, "open">;

/** Requests that wait on the car, and the way to answer them for whoever may. */
function waiting({ orgId, access, said, car, fact, waitingUnsure }: Props): { lines: Line[]; steps: NowStep[] } {
  const lines = waitingLines(said, car, fact);
  if (lines.length === 0) return { lines: waitingUnsure ? [{ text: said.t("CarWaitUnsure"), unsure: true }] : [], steps: [] };
  return { lines, steps: access.edit ? [{ kind: "link", words: "CarAnswer", href: `/${orgId}/vehicles?approvals=true` }] : [] };
}

function sold(props: Props): Now {
  const { orgId, access, said, car, parts } = props;
  const { t } = said;
  const { relations } = parts;
  const sale = saleOf(ready(relations));
  const another: NowStep[] = access.create ? [{ kind: "link", words: "SourceAnotherLikeThis", href: `/${orgId}/sales?sourceLikeVehicleId=${car._id}` }] : [];
  if (!sale) {
    const line = relations.state === "loading" ? { text: t("CarChecking") } : relations.state === "failed" ? { text: t("CarDealUnsure"), unsure: true } : { text: t("CarSoldNoDeal") };
    return { sentence: t("CarNowSold"), lines: [line], steps: another };
  }
  const named = access.customers && sale.customerName && sale.customerName !== "Unknown";
  const finished = sale.status === "COMPLETED";
  return {
    sentence: t(named ? "CarNowSoldTo" : "CarNowSold"),
    values: { customer: sale.customerName },
    turn: finished ? t("CarTurnNone") : t("CarTurnSales"),
    calm: finished,
    lines: [{ text: interpolate(t("CarSoldOn"), { date: dateText(said, sale.saleDate) }) }],
    steps: [
      ...(access.sales
        ? [{ kind: "link", words: "CarOpenDeal", href: dealLink(orgId, sale._id) } as const, { kind: "print", saleId: sale._id } as const]
        : []),
      ...another,
    ],
  };
}

function held(props: Props): Now {
  const { orgId, access, said, parts } = props;
  const { t, now } = said;
  const hold = holdOf(ready(parts.holds));
  const sale = saleOf(ready(parts.relations));
  const asks = waiting(props);
  const deal: NowStep[] = sale && access.sales ? [{ kind: "link", words: "CarOpenDeal", href: dealLink(orgId, sale._id) }] : [];
  const see: NowStep[] = [{ kind: "hold", words: "CarSeeHold" }];

  // A deposit holds the car for as long as it is with us, whatever its date says.
  const over = hold !== null && hold.origin !== "DEPOSIT" && !sale && hold.expiresAt !== undefined && hold.expiresAt < now;
  if (over && parts.relations.state === "ready")
    return {
      sentence: t("CarNowHoldOver"),
      values: { date: dateText(said, hold.expiresAt ?? now) },
      turn: t(access.edit ? "CarTurnYou" : "CarTurnManager"),
      lines: [{ text: interpolate(t("CarWith"), { who: customerText(said, access, hold.customerName) }) }, ...asks.lines],
      steps: [...see, ...asks.steps],
    };

  const customer = access.customers ? (hold?.customerName ?? (sale?.customerName !== "Unknown" ? sale?.customerName : null)) : null;
  const lines: Line[] = [];
  if (hold?.expiresAt) lines.push({ text: interpolate(t("CarHeldUntil"), { date: dateText(said, hold.expiresAt) }) });
  if (sale) lines.push({ text: t("CarHeldInDeal") });
  if (!hold && !sale) {
    if (parts.holds.state === "loading") lines.push({ text: t("CarChecking") });
    else if (parts.holds.state === "failed") lines.push({ text: t("CarHeldUnsure"), unsure: true });
    else if (parts.relations.state === "ready") lines.push({ text: t("CarHeldNoRow") });
  }
  if (parts.relations.state === "failed") lines.push({ text: t("CarDealUnsure"), unsure: true });
  return {
    sentence: t(customer ? "CarNowHeldFor" : "CarNowHeld"),
    values: customer ? { customer } : undefined,
    turn: t("CarTurnSales"),
    lines: [...lines, ...asks.lines],
    steps: [...deal, ...see, ...asks.steps],
  };
}

function away(props: Props, status: "IN_REPAIR" | "IN_INSPECTION"): Now {
  const { access, said, parts } = props;
  const { t, locale } = said;
  const repair = status === "IN_REPAIR";
  const asks = waiting(props);
  const lines: Line[] = [];
  if (repair && access.orders) {
    const { relations } = parts;
    if (relations.state === "failed") lines.push({ text: t("CarRepairUnsure"), unsure: true });
    else if (relations.state === "loading") lines.push({ text: t("CarChecking") });
    else {
      const orders = live(relations.data.workOrders).filter(isOpenOrder);
      const titles = orders.map(({ title }) => isolated(title)).join(locale === "ar" ? "، " : ", ");
      lines.push({ text: counted(said, "CarRepairOrders", orders.length, { titles }) });
    }
  }
  return {
    sentence: t(repair ? "CarNowRepair" : "CarNowInspection"),
    turn: t(repair ? "CarTurnWorkshop" : "CarTurnInspection"),
    lines: [...lines, ...asks.lines],
    steps: [
      ...(access.edit || access.askEdit ? [{ kind: "status", words: repair ? "CarRepairDone" : "CarInspectionDone" } as const] : []),
      ...asks.steps,
    ],
  };
}

function onSale(props: Props): Now {
  const { orgId, access, said, car, fact, waitingUnsure } = props;
  const { t } = said;
  const sell: NowStep[] = [
    ...(access.sell ? [{ kind: "link", words: "CarQuote", href: `/${orgId}/sales?vehicleId=${car._id}` } as const] : []),
    ...(access.edit && access.customers ? [{ kind: "hold", words: "CarReserve" } as const] : []),
  ];
  const price = (words: string): NowStep[] =>
    access.edit ? [{ kind: "edit", words }] : access.askEdit ? [{ kind: "edit", words: "CarAskPrice" }] : [];
  const turn = t(access.edit ? "CarTurnYou" : "CarTurnManager");
  if (!car.sellingPrice) return { sentence: t("CarNowNoPrice"), turn, lines: [], steps: price("CarSetPrice") };

  const days = daysHere(fact);
  if (days !== null && days >= LONG_DAYS && fact.state === "known") {
    const here = fact.facts.stock?.basis === "ARRIVED";
    return {
      sentence: t(here ? "CarNowOldHere" : "CarNowOldAdded"),
      values: { days: counted(said, "LotDays", days) },
      turn,
      lines: waitingUnsure ? [{ text: t("CarWaitUnsure"), unsure: true }] : [],
      steps: [...price("CarNewPrice"), ...sell],
    };
  }
  if (fact.state === "loading") return { sentence: t("CarNowFresh"), lines: [{ text: t("CarChecking") }], steps: sell };
  if (days === null) return { sentence: t("CarNowFresh"), lines: [{ text: t("CarNowFreshAge"), unsure: true }], steps: sell };
  if (waitingUnsure) return { sentence: t("CarNowFresh"), lines: [{ text: t("CarWaitUnsure"), unsure: true }], steps: sell };
  return { sentence: t("CarNowFresh"), turn: t("CarTurnNone"), calm: true, lines: [], steps: sell };
}

/** What is true of the car now, whose turn it is, and what to press. Said only from answers that are in. */
export function carNow(props: Props): Now {
  const { access, said, car } = props;
  const { t } = said;
  switch (car.status) {
    case "SOLD":
      return sold(props);
    case "ARCHIVED":
      return { sentence: t("CarNowArchived"), lines: [], steps: [] };
    case "RESERVED":
      return held(props);
    case "IN_REPAIR":
    case "IN_INSPECTION":
      return away(props, car.status);
  }
  const asks = waiting(props);
  // A request the page knows of comes before everything a car on sale could need.
  if (asks.steps.length > 0 || (asks.lines.length > 0 && !asks.lines[0]?.unsure))
    return { sentence: t("CarNowAsked"), turn: t(access.edit ? "CarTurnYou" : "CarTurnManager"), ...asks };
  if (car.status === "SOURCING") return { sentence: t("CarNowOrder"), turn: t("CarTurnSupplier"), ...asks };
  return onSale(props);
}
