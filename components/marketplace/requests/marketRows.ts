import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Wording } from "@/components/dashboard/showroom/wording";

export type BuyerRequest = FunctionReturnType<typeof api.marketplaceResponses.listForOrg>[number];
export type TradeIn = FunctionReturnType<typeof api.marketplaceTradeIns.listForOrg>[number];

/** Where a row stands: "ended" is over, and we never answered it. */
export type Place = "waiting" | "answered" | "ended";
type Common = Readonly<{ key: string; place: Place; name: string; cameAt: number }>;
export type BuyerRow = Common & Readonly<{ kind: "buyer"; request: BuyerRequest }>;
export type TradeRow = Common & Readonly<{ kind: "trade"; tradeIn: TradeIn }>;
export type MarketRow = BuyerRow | TradeRow;

/** Both server lists stop at their newest 100, and do not say whether there were more. */
export const LIST_LIMIT = 100;

/** Use the same closed state for the list, expanded actions and a draft already open. */
export const isShut = ({ status }: Pick<BuyerRequest, "status">) =>
  status === "EXPIRED" || status === "SPAM" || status === "ACCEPTED" || status === "COMPLETED";

function placeOfRequest({ latestResponse, status }: BuyerRequest): Place {
  if (latestResponse) return "answered";
  return isShut({ status }) ? "ended" : "waiting";
}

const buyerRow = (request: BuyerRequest): BuyerRow => ({
  kind: "buyer",
  key: `buyer-${request.requestId}`,
  place: placeOfRequest(request),
  name: request.buyerFirstName.trim(),
  cameAt: request.matchedAt,
  request,
});

const tradeRow = (tradeIn: TradeIn): TradeRow => ({
  kind: "trade",
  key: `trade-${tradeIn._id}`,
  place: tradeIn.status === "PENDING" ? "waiting" : "answered",
  name: tradeIn.buyerFirstName.trim(),
  cameAt: tradeIn.createdAt,
  tradeIn,
});

/** When we answered it, if we did. */
export function answeredAt(row: MarketRow): number | undefined {
  return row.kind === "buyer" ? row.request.latestResponse?.createdAt : row.tradeIn.offeredAt;
}

/** Whoever wants to buy soon is answered first. A trade-in says nothing about its hurry: it goes with the serious ones. */
const HURRY = { HOT: 0, WARM: 1, COLD: 2 } as const satisfies Record<BuyerRequest["buyerIntent"], number>;
const hurryOf = (row: MarketRow) => (row.kind === "buyer" ? HURRY[row.request.buyerIntent] : HURRY.WARM);
const lastTouched = (row: MarketRow) => answeredAt(row) ?? row.cameAt;

const PLACES = ["waiting", "answered", "ended"] as const satisfies readonly Place[];

/** Both lists as one: waiting first (soonest buyer, then the oldest), then what we answered, the latest first. */
export function marketRows(requests: readonly BuyerRequest[], tradeIns: readonly TradeIn[]): MarketRow[] {
  return [...requests.map(buyerRow), ...tradeIns.map(tradeRow)].sort((a, b) => {
    if (a.place !== b.place) return PLACES.indexOf(a.place) - PLACES.indexOf(b.place);
    if (a.place === "waiting") return hurryOf(a) - hurryOf(b) || a.cameAt - b.cameAt;
    return lastTouched(b) - lastTouched(a);
  });
}

export const groupsOf = (rows: readonly MarketRow[]) =>
  PLACES.map((place) => ({ place, rows: rows.filter((row) => row.place === place) })).filter((group) => group.rows.length > 0);

export const SHOWS = ["all", "waiting", "trade", "answered"] as const;
export type Show = (typeof SHOWS)[number];
export const isShown = (row: MarketRow, show: Show) =>
  show === "all" || (show === "trade" ? row.kind === "trade" : row.place === show);

/** The make and model somebody named. Empty when any car would do. */
export function carOf(row: MarketRow): { make: string; model: string } {
  const [make, model] =
    row.kind === "buyer" ? [row.request.make, row.request.model] : [row.tradeIn.currentMake, row.tradeIn.currentModel];
  return { make: make?.trim() ?? "", model: model?.trim() ?? "" };
}

/** "Kia Sorento", "Hyundai Accent 2016" for a car somebody already has, or "any car". */
export function carWords(row: MarketRow, t: Wording["t"]): string {
  const { make, model } = carOf(row);
  const words = [make, model, ...(row.kind === "trade" ? [row.tradeIn.currentYear] : [])].filter(Boolean).join(" ");
  return words || t("SoukAnyCar");
}

/** Every typed word is somewhere in the name or the car. */
export function matches(row: MarketRow, search: string): boolean {
  const { make, model } = carOf(row);
  const year = row.kind === "trade" ? String(row.tradeIn.currentYear) : "";
  const text = [row.name, make, model, year].join(" ").toLocaleLowerCase();
  return search.toLocaleLowerCase().split(/\s+/).every((word) => text.includes(word));
}
