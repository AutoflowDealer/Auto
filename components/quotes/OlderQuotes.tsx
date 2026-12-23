"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { showroomLinks } from "@/components/dashboard/showroom/links";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { applicationDealHref } from "@/components/sales/wizard/steps/OpenCashDealAction";
import { pressed } from "@/components/tasks/TaskBoard";
import { cn } from "@/lib/utils";
import { actionSlot, Card, type RowContext } from "./QuoteRow";
import { titleOf, type OlderQuote, type Scope } from "./quoteWords";
import { useOlderQuotes } from "./useOlderQuotes";

const FILTERS = { all: "QuoAll", deal: "QuoOlderDeals", ended: "QuoOlderEnded" } as const;
type Filter = keyof typeof FILTERS;

/** Letters only differ by case; Arabic and Latin digits are typed as they are stored. */
const matches = (row: OlderQuote, search: string) =>
  [row.vehicle, row.customerName].some((name) => name?.toLowerCase().includes(search));

function OlderRow({ quote, context }: { quote: OlderQuote; context: RowContext }) {
  const { t } = context.wording;
  const { orgId } = context;
  const deal = quote.outcome === "DEAL";
  // The sale's own page where there is one: a sale without an application has no other.
  const dealHref = quote.saleId
    ? showroomLinks.sale(orgId, quote.saleId)
    : quote.applicationId && applicationDealHref(orgId, quote.applicationId);
  const href = deal ? dealHref : quote.customerId && `/${orgId}/sales?customerId=${quote.customerId}`;
  const label = t(deal ? "QuoOpenDeal" : "QuoNewForCustomer");
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b py-3 [overflow-wrap:anywhere]">
      <span className="flex min-w-0 flex-[1_1_260px]">
        <Card
          quote={quote}
          context={context}
          tone={deal ? "pastStrong" : "idle"}
          mark={
            <b className={deal ? "text-[#2c664c] dark:text-[#93d3b2]" : "text-foreground"}>{t(`QuoEnd${quote.outcome}`)}</b>
          }
        />
      </span>
      <div className={actionSlot}>
        {href && (
          <Link prefetch={false} href={href} aria-label={`${label}: ${titleOf(quote, t)}`} className={outlineButton}>
            {label}
          </Link>
        )}
      </div>
    </li>
  );
}

/** Quotes that ended. The search and the filters look through the ones already here, and say so. */
export function OlderQuotes({ scope, context, priceIn }: Readonly<{
  scope: Scope;
  context: Omit<RowContext, "price">;
  priceIn: (currency: string) => RowContext["price"];
}>) {
  const { t } = context.wording;
  const { rows, currency, state, more, retry } = useOlderQuotes(context.orgId, scope);
  const [filter, setFilter] = useState<Filter>("all");
  const [typed, setTyped] = useState("");
  const status = useId();
  const search = typed.trim().toLowerCase();
  const shown = rows.filter(
    (row) => (filter === "all" || (row.outcome === "DEAL") === (filter === "deal")) && (!search || matches(row, search)),
  );
  const narrowed = search !== "" || filter !== "all";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          aria-label={t("QuoOlderSearch")}
          placeholder={t("QuoOlderSearch")}
          aria-describedby={status}
          className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
        />
        <div role="group" aria-label={t("QuoShow")} className="flex flex-wrap gap-2">
          {(Object.keys(FILTERS) as Filter[]).map((one) => (
            <button
              key={one}
              type="button"
              aria-pressed={filter === one}
              onClick={() => setFilter(one)}
              className={cn(outlineButton, pressed, "px-4")}
            >
              {t(FILTERS[one])}
            </button>
          ))}
        </div>
      </div>
      {currency !== null && shown.length > 0 && (
        <ul className="mt-4 border-t">
          {shown.map((quote) => (
            <OlderRow key={quote.quoteId} quote={quote} context={{ ...context, price: priceIn(currency) }} />
          ))}
        </ul>
      )}
      {state === "loading" && (
        <div aria-hidden className="space-y-3 border-b py-4">
          <div className={cn(skeletonBar, "h-5 w-1/2")} />
          <div className={cn(skeletonBar, "h-4 w-1/3")} />
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p id={status} role="status" className="text-muted-foreground">
          {state === "loading" && <span className="sr-only">{t("QuoLoading")}</span>}
          {state === "done" && t(rows.length === 0 ? "QuoOlderNone" : shown.length === 0 ? "QuoOlderNoMatchAll" : "QuoOlderAll")}
          {state === "more" && shown.length === 0 && t("QuoOlderNoMatch")}
        </p>
        {state === "more" && (
          <button type="button" onClick={more} className={outlineButton}>
            {t(narrowed ? "QuoOlderFurther" : "QuoMore")}
          </button>
        )}
        {state === "failed" && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="font-bold">{t(rows.length ? "QuoOlderRestFailed" : "QuoOlderFailed")}</p>
            <button type="button" onClick={retry} className={outlineButton}>
              {t("WorkRetry")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
