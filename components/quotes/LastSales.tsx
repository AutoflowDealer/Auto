"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { ChevronDown } from "lucide-react";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { quietLink } from "@/components/tasks/TaskBoard";
import { Facts } from "@/components/tasks/TaskList";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

type Props = Readonly<{
  orgId: Id<"organizations">;
  wording: Wording;
  /** Whether this person may see cars. Without it a sale is named by its customer. */
  cars: boolean;
  price: (amount: number) => string;
  onOpen: (sale: Id<"sales">) => void;
}>;

function Rows({ orgId, wording: { t, locale }, cars, price, onOpen }: Props) {
  const { results, status } = usePaginatedQuery(api.sales.list, { orgId }, { initialNumItems: 5 });
  if (status === "LoadingFirstPage")
    return (
      <div className="space-y-3 py-4">
        <p role="status" className="sr-only">{t("Loading")}</p>
        <div aria-hidden className={cn(skeletonBar, "h-5 w-1/2")} />
        <div aria-hidden className={cn(skeletonBar, "h-4 w-1/3")} />
      </div>
    );
  if (results.length === 0) return <p className="py-3 text-muted-foreground">{t("QuoSoldNone")}</p>;
  return (
    <>
      <ul>
        {results.slice(0, 5).map((sale) => (
          <li key={sale._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b py-3 [overflow-wrap:anywhere]">
            <div className="min-w-0 flex-[1_1_240px]">
              <p className="flex flex-wrap justify-between gap-x-4 font-bold">
                <bdi>{cars ? sale.vehicleSummary : sale.customerName}</bdi>
                <bdi>{price(sale.salePrice)}</bdi>
              </p>
              <p className="text-sm text-muted-foreground">
                <Facts
                  facts={[
                    cars && <bdi key="customer">{sale.customerName}</bdi>,
                    <bdi key="date">{new Date(sale.saleDate).toLocaleDateString(locale === "ar" ? "ar-JO" : "en-GB")}</bdi>,
                    sale.salespersonName && <bdi key="seller">{t("QuoSoldBy").replace("{name}", () => sale.salespersonName)}</bdi>,
                  ]}
                />
              </p>
            </div>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`${t("QuoSeeSale")}: ${cars ? sale.vehicleSummary : sale.customerName}`}
              onClick={() => onOpen(sale._id)}
              className={outlineButton}
            >
              {t("QuoSeeSale")}
            </button>
          </li>
        ))}
      </ul>
      <Link prefetch={false} href={`/${orgId}/sales/sales`} className={cn(quietLink, "mt-2")}>
        {t("QuoAllSales")}
      </Link>
    </>
  );
}

/** Closed until it is wanted, and read only then. */
export function LastSales(props: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { t } = props.wording;
  return (
    <section>
      <h2 className="border-b">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg text-start text-[1.0625rem] font-extrabold hover:underline focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        >
          {t("QuoSoldCars")}
          <ChevronDown
            aria-hidden
            className={cn("size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")}
          />
        </button>
      </h2>
      <div id={id} hidden={!open}>
        {open && (
          <LoadBoundary failed={t("QuoSoldFailed")}>
            <Rows {...props} />
          </LoadBoundary>
        )}
      </div>
    </section>
  );
}
