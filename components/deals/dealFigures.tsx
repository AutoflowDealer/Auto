"use client";

import { createContext, useCallback, useContext, useState, type ReactNode, type RefCallback } from "react";
import { Lock } from "lucide-react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { skeletonBar } from "@/components/page-kit/styles";
import { formatExactMinorAmount } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { currentDealStep } from "./dealRows";
import type { DealRow, FormatMinor, RowFigures, Translate } from "./dealTypes";

/**
 * A row's cockpit facts: the photo, the step, the selling price and the net profit are the deal
 * page's own read model (`dealListRow.figures`), gated on the server. Nothing here computes one.
 */

/**
 * How a row gets its cockpit facts. A hook supplied by the page (the live one subscribes to
 * `dealListRow.figures`); `enabled` is false until the row is near the viewport, so a long list
 * reads only the deals somebody can see. The default serves nothing: every fact reads as not checked.
 */
export type UseDealRowFigures = (row: DealRow, enabled: boolean) => RowFigures;

const useNoRowFigures: UseDealRowFigures = () => null;

export const DealRowFiguresContext = createContext<UseDealRowFigures>(useNoRowFigures);

/** A failed read stays in its own row, which then reads like a row the server served nothing for. */
export function RowFiguresBoundary({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <MoneySurfaceErrorBoundary
      fallback={<DealRowFiguresContext.Provider value={useNoRowFigures}>{children}</DealRowFiguresContext.Provider>}
    >
      {children}
    </MoneySurfaceErrorBoundary>
  );
}

export const defaultFormatMinor: FormatMinor = (amountMinor, currency) =>
  `${formatExactMinorAmount(amountMinor, currency)} ${currency}`;

/**
 * Whether the row has come near the viewport. Once true it stays true, so a row
 * scrolled past keeps its subscription rather than re-reading on every scroll.
 * Without IntersectionObserver (a test DOM, an old engine) every row is near.
 */
export function useNearViewport<T extends Element>(): [RefCallback<T>, boolean] {
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  const ref = useCallback(
    (node: T | null) => {
      if (near || node === null || typeof IntersectionObserver === "undefined") return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setNear(true);
            observer.disconnect();
          }
        },
        { rootMargin: "200px" }
      );
      observer.observe(node);
      return () => observer.disconnect();
    },
    [near]
  );
  return [ref, near];
}

/** A figure as served: an amount, still loading, or withheld with the server's reason. */
export type ServedFigure =
  | Readonly<{ kind: "AMOUNT"; text: string; negative: boolean }>
  | Readonly<{ kind: "LOADING" }>
  | Readonly<{ kind: "WITHHELD"; reason: string | null }>;

/** The read behind the row gave nothing: not "no price", and not a price of zero. */
const UNREAD = { kind: "WITHHELD", reason: "RowUnavailable" } as const satisfies ServedFigure;

function servedFigure(
  { minor, reason, currency }: { minor: number | null; reason: string | null; currency: string | null | undefined },
  formatMinor: FormatMinor
): ServedFigure {
  if (minor === null || !currency) return { kind: "WITHHELD", reason };
  return { kind: "AMOUNT", text: formatMinor(minor, currency), negative: minor < 0 };
}

/** Everything a row shows from its cockpit facts. A price the list served never waits on them. */
export function useRowFacts(row: DealRow, enabled: boolean, formatMinor: FormatMinor) {
  const useFigures = useContext(DealRowFiguresContext);
  const figures = useFigures(row, enabled);
  const listed: ServedFigure | null =
    row.amountLabel === null ? null : { kind: "AMOUNT", text: row.amountLabel, negative: false };
  if (!figures) {
    const pending: ServedFigure = figures === undefined ? { kind: "LOADING" } : UNREAD;
    return {
      read: figures === undefined ? ("LOADING" as const) : ("UNREAD" as const),
      photoUrl: null,
      consigned: false,
      step: null,
      price: listed ?? pending,
      profit: pending,
    };
  }
  const { currency } = figures;
  return {
    read: "SERVED" as const,
    photoUrl: figures.photoUrl,
    consigned: figures.consigned,
    step: currentDealStep(figures.stages),
    price:
      listed ??
      servedFigure({ minor: figures.sellingPriceMinor, reason: figures.sellingPriceReason, currency }, formatMinor),
    profit: servedFigure({ minor: figures.netProfitMinor, reason: figures.netProfitReason, currency }, formatMinor),
  };
}

export type RowFacts = ReturnType<typeof useRowFacts>;

/** Why a figure is not shown, by the reason the server gave. Any other reason reads "not calculable yet". */
const WITHHELD: Readonly<Record<string, Readonly<{ label: string; locked: boolean }>>> = {
  CostAccessRequired: { label: "DealsFigureNeedsCostAccess", locked: true },
  FinanceAccessRequired: { label: "DealsFigureNeedsFinanceAccess", locked: true },
  PriceNotRecorded: { label: "DealsPriceNotRecorded", locked: false },
  RowUnavailable: { label: "WorkTurnUnknown", locked: false },
};
const NOT_CALCULABLE = { label: "DealsFigureNotCalculable", locked: false };

/** A money figure, or in words why it is not shown: never a zero, and never a bare dash. */
export function Figure({ figure, t, className }: Readonly<{ figure: ServedFigure; t: Translate; className?: string }>) {
  switch (figure.kind) {
    case "LOADING":
      return (
        <span className={cn(skeletonBar, "inline-block h-4 w-20 align-middle")}>
          <span className="sr-only">{t("DealsFigureLoading")}</span>
        </span>
      );
    case "AMOUNT": {
      // The number (and its sign) is its own left-to-right run, the currency label its own: an
      // Arabic label never pulls the minus sign or the digits out of order.
      const [amount, ...label] = figure.text.split(" ");
      return (
        <span className={cn("whitespace-nowrap font-extrabold", figure.negative && "text-(--show-accent-text)", className)} data-negative={figure.negative || undefined}>
          <bdi dir="ltr">{amount}</bdi>
          {label.length > 0 && <> <bdi>{label.join(" ")}</bdi></>}
        </span>
      );
    }
    case "WITHHELD": {
      const { label, locked } = WITHHELD[figure.reason ?? ""] ?? NOT_CALCULABLE;
      return (
        <span data-fact="figure-withheld" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          {locked && <Lock aria-hidden className="size-3.5 shrink-0" />}
          <span>{t(label)}</span>
        </span>
      );
    }
    default: {
      const unreachable: never = figure;
      return unreachable;
    }
  }
}
