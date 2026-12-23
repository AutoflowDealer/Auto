import { skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { sectionNote } from "../SectionRows";
import type { MoneyCell, MoneyView } from "./dealPageMoney";
import type { T } from "./dealPageText";

/** "Where is the money?" Someone who may not see the deal's money gets one line saying so, and no figure. */
export function DealMoneyCells({ view, t }: Readonly<{ view: MoneyView; t: T }>) {
  if (view.state === "HIDDEN") return null;
  if (view.state === "WITHHELD") {
    return (
      <p className={cn(sectionNote, "mt-10")}>
        {t("MoneyPanelHidden")}
        {view.invoiceOpen && (
          <span data-testid="deal-customer-invoice-state">
            {" · "}
            {t("CustomerInvoiceStateOpen")}
          </span>
        )}
      </p>
    );
  }
  return (
    <section aria-labelledby="deal-money-title" className="mt-10" data-testid="deal-money-cells" data-state={view.state}>
      <h2 id="deal-money-title" className="mb-3 text-xl font-extrabold">
        {t("DealPageMoney")}
      </h2>
      <Body view={view} t={t} />
    </section>
  );
}

const frame =
  "grid grid-cols-2 overflow-hidden rounded-[18px] border @min-[640px]:auto-cols-fr @min-[640px]:grid-flow-col @min-[640px]:grid-cols-none @min-[640px]:rounded-[22px]";
/** Rules between the cells: two columns on a phone, one row beside. An odd last cell takes the whole row. */
const cellBox =
  "min-w-0 p-3.5 even:border-s nth-[n+3]:border-t odd:last:col-span-2 @min-[640px]:p-5 @min-[640px]:not-first:border-s @min-[640px]:nth-[n+3]:border-t-0 @min-[640px]:odd:last:col-span-1";

function Body({ view, t }: Readonly<{ view: Exclude<MoneyView, { state: "HIDDEN" | "WITHHELD" }>; t: T }>) {
  switch (view.state) {
    case "LOADING":
      return (
        <div className={frame}>
          <span className="sr-only">{t("DealPageChecking")}</span>
          {[0, 1, 2, 3].map((cell) => (
            <div key={cell} aria-hidden className={cellBox}>
              <div className={cn(skeletonBar, "h-4 w-2/3")} />
              <div className={cn(skeletonBar, "mt-3 h-7 w-4/5")} />
            </div>
          ))}
        </div>
      );
    case "FAILED":
      return (
        <p role="alert" className="rounded-[18px] border px-5 py-4 font-semibold text-(--show-amber-text)">
          {t("DealPageMoneyFailed")}
        </p>
      );
    case "UNUSABLE":
      return (
        <div role="alert" className="rounded-[18px] border px-5 py-4">
          <p className="font-bold text-(--show-amber-text)">{t("EconomicsCurrencyUnusable")}</p>
          <p className="text-muted-foreground">{t("EconomicsCurrencyUnusableHint")}</p>
        </div>
      );
    case "READY":
      return (
        <dl className={frame}>
          {view.cells.map((cell) => (
            <Cell key={cell.id} cell={cell} />
          ))}
        </dl>
      );
  }
}

function Cell({ cell }: Readonly<{ cell: MoneyCell }>) {
  const quiet = cell.awaited ? "text-(--show-cash-soft)" : "text-muted-foreground";
  return (
    <div
      data-testid={`deal-money-${cell.id}`}
      className={cn(cellBox, cell.awaited && "bg-(--show-cash) text-(--show-ink-text)")}
    >
      <dt className={cn("break-words font-semibold", quiet)}>{cell.label}</dt>
      <dd>
        {"amount" in cell.value ? (
          <Figure amount={cell.value.amount} />
        ) : (
          <span className="block text-[1.0625rem] font-extrabold leading-[2.03] @min-[640px]:text-xl @min-[640px]:leading-[2.03]">
            {cell.value.word}
          </span>
        )}
        {cell.note && <span className={cn("block text-sm", quiet)}>{cell.note}</span>}
      </dd>
    </div>
  );
}

/** "15,000 JOD": the number large, its currency small. */
function Figure({ amount }: Readonly<{ amount: string }>) {
  const gap = amount.lastIndexOf(" ");
  const [number, currency] = gap === -1 ? [amount, ""] : [amount.slice(0, gap), amount.slice(gap + 1)];
  return (
    <span className="block text-[1.375rem] font-extrabold leading-[1.5] @min-[640px]:text-[1.6875rem]">
      <bdi dir="ltr" className="break-words">
        {number}
      </bdi>
      {currency && <span className="text-[0.9375rem] font-semibold"> {currency}</span>}
    </span>
  );
}
