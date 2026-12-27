/** One line of a list of money: what it is, how it stands, and its amount at the end. */
import type { ReactNode } from "react";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { formatExactMinorAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import type { Minor } from "./minorMoney";

/** The number stands apart from the text's direction, so that a minus stays in front of it. */
export function MinorAmount({ amount: { minor, currency }, said: { locale } }: Readonly<{ amount: Minor; said: Wording }>) {
  return (
    <>
      <bdi dir="ltr">{formatExactMinorAmount(minor, currency)}</bdi>
      {"\u00a0"}
      <small className="text-sm font-medium text-muted-foreground">{moneyDisplayLabel(currency, locale)}</small>
    </>
  );
}

const DOTS = {
  done: "bg-[#2c664c] dark:bg-[#93d3b2]",
  waiting: "bg-(--show-amber)",
  quiet: "bg-(--show-past)",
} as const;
export type Tone = keyof typeof DOTS;

export function MoneyLine({ name, small, state, children }: Readonly<{
  name: string;
  /** A quiet line under the name. */
  small?: ReactNode;
  /** How it stands: a colour never comes without its words. */
  state?: Readonly<{ tone: Tone; words: string }> | null;
  /** The amount, or why there is none. */
  children: ReactNode;
}>) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-0.5 [overflow-wrap:anywhere] @min-[760px]:grid @min-[760px]:grid-cols-[minmax(0,1fr)_16rem_11rem]">
      <span className="min-w-0">
        <bdi data-line-name className="block text-[1.0625rem] font-extrabold">{name}</bdi>
        {small && <span className="block text-[0.9375rem] text-muted-foreground">{small}</span>}
      </span>
      {state ? (
        <span className="order-last flex w-full items-center gap-2 text-[0.9375rem] font-semibold @min-[760px]:order-none">
          <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", DOTS[state.tone])} />
          {state.words}
        </span>
      ) : (
        <span className="hidden @min-[760px]:block" />
      )}
      <span className="ms-auto text-end text-[1.0625rem] font-extrabold">{children}</span>
    </span>
  );
}

/** A fact and its answer, for the inside of a row. */
export function Fact({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.9375rem] text-muted-foreground">{name}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}
export const facts = "grid gap-x-8 gap-y-3 @min-[480px]:grid-cols-2 @min-[900px]:grid-cols-4";
