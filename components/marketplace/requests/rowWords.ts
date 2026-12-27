import type { Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { carWords, type BuyerRequest, type MarketRow } from "./marketRows";
import { MARKET_CURRENCY } from "./replyForm";

export type Tone = "urgent" | "warning" | "good" | "quiet";
export type RowStatus = Readonly<{ tone: Tone; text: string }>;

const INTENT_TONES = { HOT: "urgent", WARM: "warning", COLD: "quiet" } as const satisfies Record<BuyerRequest["buyerIntent"], Tone>;

/** Where the row stands, in a few words: how soon they want to buy, what we said, or how it ended. */
export function statusOf(row: MarketRow, t: Wording["t"]): RowStatus {
  if (row.kind === "trade") {
    const { status } = row.tradeIn;
    if (status === "PENDING") return { tone: "warning", text: t("SoukNeedsOffer") };
    return { tone: status === "ACCEPTED" ? "good" : "quiet", text: t(`SoukTrade_${status}`) };
  }
  const { latestResponse, status, buyerIntent } = row.request;
  if (row.place === "waiting") return { tone: INTENT_TONES[buyerIntent], text: t(`SoukIntent_${buyerIntent}`) };
  if (row.place === "ended" || !latestResponse) return { tone: "quiet", text: t(`SoukEnded_${status}`) };
  return { tone: latestResponse.kind === "NOT_AVAILABLE" ? "quiet" : "good", text: t(`SoukSaid_${latestResponse.kind}`) };
}

/** Two facts beside each other, with the language's own comma. */
export const together = (facts: readonly string[], locale: Wording["locale"]) =>
  facts.filter(Boolean).join(locale === "ar" ? "، " : ", ");

export const kilometres = (count: number, t: Wording["t"]) => interpolate(t("SoukKm"), { n: count.toLocaleString("en-US") });
export const jod = (amount: number, locale: Wording["locale"]) => formatMoneyDisplay(amount, MARKET_CURRENCY, locale);

/** The quiet line under the name: where and how they pay, or how far the car has gone. */
export function factsLine(row: MarketRow, { t, locale }: Wording): string {
  if (row.kind === "trade") return kilometres(row.tradeIn.currentMileage, t);
  return together([row.request.buyerCity.trim(), t(`SoukPay_${row.request.paymentType}`)], locale);
}

/** "10,000 to 12,000", "Up to 12,000", or nothing when neither end is known. */
export function rangeWords(from: number | undefined, to: number | undefined, said: (value: number) => string, t: Wording["t"]): string | null {
  if (from !== undefined && to !== undefined)
    return from === to ? said(from) : interpolate(t("SoukBetween"), { from: said(from), to: said(to) });
  if (from !== undefined) return interpolate(t("SoukFrom"), { from: said(from) });
  return to === undefined ? null : interpolate(t("SoukUpTo"), { to: said(to) });
}

export const nameOf = (row: MarketRow, t: Wording["t"]) => row.name || t("SoukNoName");

/** What fills "{name} is looking for {car}". */
export const titleValues = (row: MarketRow, t: Wording["t"]) => ({ name: nameOf(row, t), car: carWords(row, t) });
export const titleOf = (row: MarketRow, t: Wording["t"]) => t(row.kind === "buyer" ? "SoukRowBuyer" : "SoukRowTrade");
