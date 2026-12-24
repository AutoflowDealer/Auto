import { skeletonBar } from "@/components/page-kit/styles";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { formatMoneyAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import type { AccountingView, Figure, Money } from "./accountingView";

const NAMES = ["customers", "finance", "banks"] as const;
type Name = (typeof NAMES)[number];

/** A colour always comes with its line's words. */
const TONES = {
  customers: "bg-(--show-accent)",
  finance: "bg-(--show-cash)",
  banks: "bg-[#2c664c] dark:bg-[#93d3b2]",
} as const satisfies Record<Name, string>;

/** Why a line has words where the others have an amount. */
function wordsFor(name: Name, state: Exclude<Money["state"], "known">): string {
  if (state === "loading") return "BooksReadingOne";
  if (state === "none") return name === "banks" ? "BooksNoBank" : "BooksNothing";
  return state === "unsure" ? "BooksUnsure" : "BooksUnread";
}

/** The number stands apart from the text's direction, so that a minus stays in front of it. */
function Amount({ figure, atLeast, wording: { t, locale } }: Readonly<{ figure: Figure; atLeast: boolean; wording: Wording }>) {
  const [before, after] = atLeast ? t("BooksAtLeast").split("{amount}") : ["", ""];
  return (
    <span className="font-bold">
      {before}
      <bdi dir="ltr">{formatMoneyAmount(figure.amount, figure.currency, figure.scale)}</bdi>
      {"\u00a0"}
      <small className="text-sm font-medium text-muted-foreground">{moneyDisplayLabel(figure.currency, locale)}</small>
      {after}
    </span>
  );
}

/**
 * One line for each figure of one currency, over a bar. Bars share a scale only within a currency, and a figure
 * that is not above zero, or that is not known, has none.
 */
export function FigureBars({ view, wording }: Readonly<{ view: AccountingView; wording: Wording }>) {
  const { t } = wording;
  const longest = new Map<string, number>();
  for (const name of NAMES) {
    const money = view[name];
    if (money?.state !== "known") continue;
    for (const { currency, amount } of money.figures) longest.set(currency, Math.max(longest.get(currency) ?? 0, amount));
  }
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-y-3 @min-[640px]:grid-cols-[auto_minmax(0,1fr)_auto] @min-[640px]:gap-x-6">
      {NAMES.flatMap((name) => {
        const money = view[name];
        if (money === null) return [];
        const lines = money.state === "known" ? money.figures : [null];
        return lines.map((figure) => (
          <li
            key={`${name}-${figure?.currency ?? ""}`}
            data-figure={name}
            // On a phone the bar is under its words, and an amount too long to stand beside its name goes under it.
            className="flex flex-wrap items-center gap-x-3 gap-y-1 @min-[640px]:col-span-full @min-[640px]:grid @min-[640px]:grid-cols-subgrid @min-[640px]:gap-x-6"
          >
            <span>{t(`BooksBar_${name}`)}</span>
            <div aria-hidden className="order-last w-full empty:hidden @min-[640px]:order-none @min-[640px]:empty:block">
              {figure && figure.amount > 0 && (
                <div
                  data-bar={name}
                  className={cn(
                    "h-2.5 min-w-1 rounded-[5px] @min-[640px]:h-3.5",
                    money.state === "known" && money.atLeast ? "bg-(--show-past)" : TONES[name],
                  )}
                  style={{ width: `${(figure.amount / longest.get(figure.currency)!) * 100}%` }}
                />
              )}
            </div>
            <div className="ms-auto text-end">
              {money.state === "known" && figure ? (
                <Amount figure={figure} atLeast={money.atLeast} wording={wording} />
              ) : (
                money.state !== "known" && (
                  <span className={cn("text-muted-foreground", money.state === "loading" && cn(skeletonBar, "inline-block w-24 text-transparent"))}>
                    {t(wordsFor(name, money.state))}
                  </span>
                )
              )}
            </div>
          </li>
        ));
      })}
    </ul>
  );
}
