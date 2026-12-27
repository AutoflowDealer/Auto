"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import { withValues } from "@/components/page-kit/StatusPanel";
import { outlineButton } from "@/components/page-kit/styles";
import { When } from "@/components/page-kit/When";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { howLong } from "@/components/leads/leadView";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { answeredAt, carOf, isShut, type BuyerRow, type MarketRow, type TradeRow } from "./marketRows";
import { factsLine, jod, kilometres, rangeWords, statusOf, titleOf, titleValues, type Tone } from "./rowWords";

export type Ask = "reply" | "pass" | "offer";
export type RowPage = Readonly<{
  said: Wording & { now: number };
  /** Where the leads are, for someone who may see them. */
  leadsHref: string | null;
  repliesPaused: boolean;
  onAsk: (row: MarketRow, ask: Ask) => void;
}>;

const TEXT_TONES: Record<Tone, string> = {
  urgent: "text-(--show-accent-text)",
  warning: "text-(--show-amber-text)",
  good: "text-[#2c664c] dark:text-[#93d3b2]",
  quiet: "text-muted-foreground",
};
const linkLook = "inline-flex min-h-11 items-center font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";

/** One request: who, which car, and where it stands. Opening it shows what they wrote and what can be done. */
export function MarketRowItem({ row, page }: Readonly<{ row: MarketRow; page: RowPage }>) {
  const { said } = page;
  const { t, locale, now } = said;
  const [open, setOpen] = useState(false);
  const status = statusOf(row, t);
  const sentAt = answeredAt(row);
  const time = howLong(said, sentAt ?? row.cameAt, now);
  const offer = row.kind === "trade" ? row.tradeIn.offerAmountJod : undefined;
  return (
    <li className="border-b">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group/row">
        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-lg px-1 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[560px]:gap-5 [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="w-10 shrink-0 @min-[560px]:w-13">
            <CarShape shape={carShapeFor(carOf(row))} tone={row.place === "waiting" ? "sold" : "past"} />
          </span>
          <span className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-0.5 [overflow-wrap:anywhere] @min-[640px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <span className="min-w-0">
              <span className="block text-[1.0625rem] font-bold leading-normal">{withValues(titleOf(row, t), titleValues(row, t))}</span>
              <span className="block text-[0.9375rem] text-muted-foreground">{factsLine(row, said)}</span>
            </span>
            <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-4">
              <span className="min-w-0 text-[0.9375rem]">
                <span className={cn("flex items-center gap-2 font-semibold", TEXT_TONES[status.tone])}>
                  <span aria-hidden className="size-2 shrink-0 rounded-full bg-current" />
                  {status.text}
                </span>
                <span className="block text-muted-foreground">{interpolate(t(sentAt ? "SoukSent" : "SoukCame"), { time })}</span>
              </span>
              {offer !== undefined && <span className="font-extrabold">{jod(offer, locale)}</span>}
            </span>
          </span>
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground transition-transform group-open/row:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        {open && (
          <div className="space-y-4 px-1 pb-5 pt-1 @min-[560px]:ps-19">
            {row.kind === "buyer" ? <BuyerOpened row={row} page={page} /> : <TradeOpened row={row} page={page} />}
          </div>
        )}
      </details>
    </li>
  );
}

type Fact = readonly [term: string, value: ReactNode];

function Facts({ facts }: Readonly<{ facts: readonly Fact[] }>) {
  return (
    <dl className="grid gap-x-8 gap-y-2 @min-[640px]:grid-cols-2">
      {facts.map(
        ([term, value]) =>
          value && (
            <div key={term} className="flex min-w-0 flex-wrap justify-between gap-x-4 border-b border-dashed pb-2 [overflow-wrap:anywhere]">
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="font-bold">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

function BuyerOpened({ row, page }: Readonly<{ row: BuyerRow; page: RowPage }>) {
  const { t, locale, now } = page.said;
  const { request } = row;
  const money = (amount: number) => jod(amount, locale);
  const sentAt = answeredAt(row);
  const canReply = !page.repliesPaused && !request.latestResponse && !isShut(request);
  return (
    <>
      <Facts
        facts={[
          [t("SoukCity"), request.buyerCity.trim() && <bdi>{request.buyerCity}</bdi>],
          [t("SoukPay"), t(`SoukPay_${request.paymentType}`)],
          [t("SoukBudget"), rangeWords(request.priceMin, request.priceMax, money, t)],
          [t("SoukMonthly"), request.monthlyBudget !== undefined && money(request.monthlyBudget)],
          [t("SoukYears"), rangeWords(request.yearMin, request.yearMax, year => String(year), t)],
          [t("SoukSoon"), t(`SoukSoon_${request.buyerTimeframe}`)],
          [t("SoukCameAt"), <When key="came" at={row.cameAt} now={now} />],
          [t("SoukSentAt"), sentAt !== undefined && <When key="sent" at={sentAt} now={now} />],
        ]}
      />
      {request.latestResponse && request.status === "ACCEPTED" && (
        <p>
          {t("SoukAcceptedSome")} {page.leadsHref && <Link href={page.leadsHref} className={linkLook}>{t("SoukOpenLeads")}</Link>}
        </p>
      )}
      {canReply && (
        <div className="flex flex-wrap gap-2.5">
          <button type="button" aria-haspopup="dialog" onClick={() => page.onAsk(row, "reply")} className={outlineButton}>
            {t("SoukReply")}
          </button>
          <button type="button" aria-haspopup="dialog" onClick={() => page.onAsk(row, "pass")} className={outlineButton}>
            {t("SoukPass")}
          </button>
        </div>
      )}
    </>
  );
}

function TradeOpened({ row, page }: Readonly<{ row: TradeRow; page: RowPage }>) {
  const { t, locale, now } = page.said;
  const { tradeIn } = row;
  const sentAt = answeredAt(row);
  return (
    <>
      <Facts
        facts={[
          [t("SoukMileage"), kilometres(tradeIn.currentMileage, t)],
          [t("SoukState"), t(`SoukState_${tradeIn.condition}`)],
          [t("SoukOwnerNote"), tradeIn.notes?.trim() && <bdi>{tradeIn.notes}</bdi>],
          [t("SoukCameAt"), <When key="came" at={row.cameAt} now={now} />],
          [t("SoukOurOffer"), tradeIn.offerAmountJod !== undefined && jod(tradeIn.offerAmountJod, locale)],
          [t("SoukSentAt"), sentAt !== undefined && <When key="sent" at={sentAt} now={now} />],
        ]}
      />
      {tradeIn.status === "ACCEPTED" && (
        <p>
          {t("SoukAcceptedOurs")}{" "}
          {page.leadsHref && tradeIn.leadId && (
            <Link href={`${page.leadsHref}/${tradeIn.leadId}`} className={linkLook}>{t("SoukOpenLead")}</Link>
          )}
        </p>
      )}
      {tradeIn.status === "PENDING" && (
        <button type="button" aria-haspopup="dialog" onClick={() => page.onAsk(row, "offer")} className={outlineButton}>
          {t("SoukOffer")}
        </button>
      )}
    </>
  );
}
