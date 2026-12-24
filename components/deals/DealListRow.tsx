"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { leadDate } from "@/components/leads/leadDates";
import { CarShape, type CarTone } from "@/components/page-kit/CarShape";
import { skeletonBar } from "@/components/page-kit/styles";
import { formatDealNumber } from "@/lib/deals/dealNumber";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { carShapeOf } from "./carNames";
import { Figure, useNearViewport, useRowFacts, type RowFacts } from "./dealFigures";
import { dealLinkName, dealNeed, dealTurn, type DealTurn } from "./dealTurns";
import type { DealRow, FormatMinor, Translate } from "./dealTypes";

const TURN_CAR: Record<DealTurn, CarTone> = { OURS: "sold", OTHERS: "waiting", UNKNOWN: "outline", CLOSED: "past" };
const TURN_DOT: Record<DealTurn, string> = {
  OURS: "bg-(--show-accent)",
  OTHERS: "border-2 border-(--show-accent)",
  UNKNOWN: "bg-(--show-amber)",
  CLOSED: "bg-(--show-idle)",
};
const DATE_LABEL: Record<DealRow["sinceKind"], string> = {
  UPDATED: "DealsDateUpdated",
  CREATED: "DealsDateCreated",
  SALE_DATE: "DealsDateSale",
};

/** The car's own photo when the server serves one, otherwise its mark. A photo that fails to load gives the mark. */
function CarPicture({ row, turn, photoUrl }: Readonly<{ row: DealRow; turn: DealTurn; photoUrl: string | null }>) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!photoUrl || photoUrl === failedUrl) return <CarShape shape={carShapeOf(row.vehicleDesc)} tone={TURN_CAR[turn]} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Convex storage URLs have no stable dimensions; the frame fixes the size.
    <img
      src={photoUrl}
      alt=""
      loading="lazy"
      className="aspect-[4/3] w-full rounded-lg object-cover"
      onError={() => setFailedUrl(photoUrl)}
      data-testid="deal-row-photo"
    />
  );
}

/** Who it is with; where that is not known, its status as served; otherwise the salesperson on it. */
function whoLine(row: DealRow, turn: DealTurn, t: Translate): string {
  if (turn === "UNKNOWN") return interpolate(t("DealsStatusIs"), { status: row.statusLabel });
  if (turn === "OTHERS") {
    return row.financierLabel ? interpolate(t("DealsWithNamed"), { name: row.financierLabel }) : t("DealsWithFinancier");
  }
  return row.salespersonName ? interpolate(t("DealsSeller"), { name: row.salespersonName }) : t("DealsNoSeller");
}

function paymentKind(row: DealRow, t: Translate): string {
  return t(row.kind === "CASH" ? "DealsFilterCash" : "DealsFilterFinanced");
}

function Fact({ name, label, children }: Readonly<{ name: string; label: string; children: ReactNode }>) {
  return (
    <div data-fact={name} className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-bold">{children}</dd>
    </div>
  );
}

/** The step the deal page itself is on, or that it is not stated. Blocked is a mark and a word, not only a colour. */
function StepText({ facts, t }: Readonly<{ facts: RowFacts; t: Translate }>) {
  if (facts.read === "LOADING") {
    return (
      <span className={cn(skeletonBar, "inline-block h-4 w-24 align-middle")}>
        <span className="sr-only">{t("DealsFigureLoading")}</span>
      </span>
    );
  }
  if (facts.read === "UNREAD") return <>{t("WorkTurnUnknown")}</>;
  if (facts.step === null) return <>{t("DealsStepUnknown")}</>;
  switch (facts.step.kind) {
    case "LIVE":
      return (
        <span data-blocked={facts.step.blocked || undefined}>
          {t(facts.step.labelKey)}
          {facts.step.blocked && (
            <span className="ms-2 inline-flex items-center gap-1 text-sm text-(--show-amber-text)">
              <AlertTriangle aria-hidden className="size-3.5" />
              {t("StageStateBlocked")}
            </span>
          )}
        </span>
      );
    case "DONE":
      return <>{t("DealsStepDone")}</>;
    case "STOPPED":
      return <>{t("StageStateStopped")}</>;
    default: {
      const unreachable: never = facts.step;
      return unreachable;
    }
  }
}

/** One deal: the car, whose it is, what it needs, who it is with and the price. The whole line opens the deal. */
export function DealListRow({ row, t, locale, formatMinor }: Readonly<{
  row: DealRow;
  t: Translate;
  locale: string;
  formatMinor: FormatMinor;
}>) {
  const [ref, near] = useNearViewport<HTMLLIElement>();
  const facts = useRowFacts(row, near, formatMinor);
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const turn = dealTurn(row);
  const number = formatDealNumber(row.dealNumber);
  return (
    <li ref={ref} data-testid={`deal-row-${row.key}`} data-turn={turn} className="border-b [overflow-wrap:anywhere]">
      <div className="relative flex items-center gap-3 py-3 @min-[640px]:gap-4">
        <div className="w-16 shrink-0 self-start pt-1 @min-[640px]:w-[4.75rem] @min-[640px]:self-center @min-[640px]:pt-0">
          <CarPicture row={row} turn={turn} photoUrl={facts.photoUrl} />
        </div>
        <div className="grid min-w-0 flex-1 gap-x-5 gap-y-1 @min-[640px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1.25fr)_minmax(0,0.7fr)] @min-[640px]:items-center">
          <div className="min-w-0">
            <Link
              prefetch={false}
              href={row.href}
              aria-label={dealLinkName(row, t)}
              className="font-extrabold after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--show-accent-text)"
            >
              <bdi>{row.vehicleDesc}</bdi>
            </Link>
            <p className="text-[0.9375rem] text-muted-foreground">
              <bdi>{row.customerName}</bdi>
              {" · "}
              <span data-fact="kind" data-kind={row.kind}>{paymentKind(row, t)}</span>
              {number && (
                <>
                  {" · "}
                  <bdi dir="ltr" data-testid="deal-row-number" className="whitespace-nowrap">{number}</bdi>
                </>
              )}
            </p>
          </div>
          <div className="min-w-0">
            <p data-fact="need" className="flex items-baseline gap-2 font-bold">
              <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", TURN_DOT[turn])} />
              <span>{dealNeed(row, t)}</span>
            </p>
            <p data-fact="who" className="ps-[1.125rem] text-[0.9375rem] text-muted-foreground">{whoLine(row, turn, t)}</p>
          </div>
          <p data-fact="price" className="min-w-0 @min-[640px]:text-end">
            <span className="sr-only">{t("DealsPrice")}: </span>
            <Figure figure={facts.price} t={t} />
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          aria-label={`${t("DealsRowDetails")}: ${[row.customerName, number].filter(Boolean).join(" · ")}`}
          onClick={() => setOpen(!open)}
          className="relative z-10 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-(--show-panel) hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        >
          <ChevronDown aria-hidden className={cn("size-5 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <dl
          id={detailsId}
          className="mb-4 grid grid-cols-2 gap-x-5 gap-y-3 rounded-[18px] bg-(--show-panel) px-4 py-4 @max-[359px]:grid-cols-1 @min-[760px]:grid-cols-3"
        >
          <Fact name="step" label={t("DealsDetailStep")}><StepText facts={facts} t={t} /></Fact>
          <Fact name="status" label={t("DealsDetailStatus")}>{row.statusLabel}</Fact>
          <Fact name="net-profit" label={t("DealsDetailProfit")}><Figure figure={facts.profit} t={t} /></Fact>
          <Fact name="payment" label={t("DealsDetailPayment")}>
            {paymentKind(row, t)}
            {row.financierLabel && <>{" · "}<bdi data-fact="financier">{row.financierLabel}</bdi></>}
            {facts.consigned && <span data-fact="consigned">{" · "}{t("DealsConsignedTag")}</span>}
          </Fact>
          <Fact name="owner" label={t("DealsDetailSeller")}>
            <bdi>{row.salespersonName || t("DealsNoSeller")}</bdi>
          </Fact>
          <Fact name="date" label={t(DATE_LABEL[row.sinceKind])}><bdi>{leadDate(row.since, locale)}</bdi></Fact>
        </dl>
      )}
    </li>
  );
}
