"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { leadDate } from "@/components/leads/leadDates";
import { CarShape } from "@/components/page-kit/CarShape";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { carShapeOf } from "./carNames";
import type { Translate } from "./dealTypes";

/** One sale as `sales.list` serves it. */
export type SoldSale = FunctionReturnType<typeof api.sales.list>["page"][number];

/** What someone may do with a sale from the list. An action they may not do is absent. */
export type SoldActions = Readonly<{
  onTrail: (sale: SoldSale) => void;
  onPrint: (sale: SoldSale) => void;
  onEdit?: (sale: SoldSale) => void;
  onDelete?: (sale: SoldSale) => void;
}>;

const STATUS = {
  COMPLETED: { label: "SoldCompleted", dot: "bg-[#2c664c] dark:bg-[#93d3b2]", car: "sold" },
  PENDING: { label: "SoldPending", dot: "bg-(--show-amber)", car: "waiting" },
  CANCELLED: { label: "SoldCancelled", dot: "bg-(--show-idle)", car: "past" },
} as const satisfies Record<SoldSale["status"], object>;

function Fact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-bold">{children}</dd>
    </div>
  );
}

/** One sale: the car, the customer, its status and date, and the price. Opened, what can be done with it. */
export function SoldRow({ sale, dealHref, price, actions, t, locale }: Readonly<{
  sale: SoldSale;
  dealHref: string;
  /** Formatted with the organization's currency. */
  price: string;
  actions: SoldActions;
  t: Translate;
  locale: string;
}>) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const status = STATUS[sale.status];
  const { onEdit, onDelete } = actions;
  const button = cn(outlineButton, "px-4");
  return (
    <li data-testid={`sold-row-${sale._id}`} className="border-b [overflow-wrap:anywhere]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 rounded-lg py-3 text-start hover:bg-(--show-panel) focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:gap-4"
      >
        <span className="w-16 shrink-0 self-start pt-1 @min-[640px]:w-[4.75rem] @min-[640px]:self-center @min-[640px]:pt-0">
          <CarShape shape={carShapeOf(sale.vehicleSummary)} tone={status.car} />
        </span>
        <span className="grid min-w-0 flex-1 gap-x-5 gap-y-1 @min-[640px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1.25fr)_minmax(0,0.7fr)] @min-[640px]:items-center">
          <span className="min-w-0">
            {/* The line is the block and the name the inline run: a name in the other script still starts at the line's start. */}
            <span className="block font-extrabold"><bdi>{sale.vehicleSummary}</bdi></span>
            <span className="block text-[0.9375rem] text-muted-foreground"><bdi>{sale.customerName}</bdi></span>
          </span>
          <span className="min-w-0">
            <span className="flex items-baseline gap-2 font-bold">
              <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", status.dot)} />
              {t(status.label)}
            </span>
            <span className="block ps-[1.125rem] text-[0.9375rem] text-muted-foreground">
              {t("DealsDateSale")}: <bdi>{leadDate(sale.saleDate, locale)}</bdi>
            </span>
          </span>
          <span className="min-w-0 whitespace-nowrap font-extrabold @min-[640px]:text-end">
            <span className="sr-only">{t("SoldPrice")}: </span>
            <bdi>{price}</bdi>
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn("mx-3 size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>
      {open && (
        <div id={detailsId} className="mb-4 mt-1 space-y-4 rounded-[18px] bg-(--show-panel) px-4 py-4">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-3 @max-[359px]:grid-cols-1">
            <Fact label={t("SoldVin")}>
              <bdi dir="ltr">{sale.vehicleVin || "—"}</bdi>
            </Fact>
            <Fact label={t("DealsDetailSeller")}>
              <bdi>{sale.salespersonName || t("DealsNoSeller")}</bdi>
            </Fact>
          </dl>
          <div className="flex flex-wrap gap-2.5">
            <Link prefetch={false} href={dealHref} className={button}>{t("SoldOpenDeal")}</Link>
            <button type="button" onClick={() => actions.onTrail(sale)} className={button}>{t("SoldTrail")}</button>
            <button type="button" onClick={() => actions.onPrint(sale)} className={button}>{t("SoldPrint")}</button>
            {onEdit && <button type="button" onClick={() => onEdit(sale)} className={button}>{t("SoldEdit")}</button>}
            {onDelete && (
              <button type="button" onClick={() => onDelete(sale)} className={cn(button, "text-(--show-accent-text)")}>
                {t("SoldDelete")}
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
