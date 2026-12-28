/** What an expense window says around its questions: its title, what it is about, and what its button will do. */
import type { ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import type { ExpenseDialogProps } from "./expense.schema";
import { amountInFull, amountSoFar, isTooFine, type ExpenseDraft } from "./expenseForm";
import type { useExpenseMoney } from "./useExpenseMoney";

type Expense = ExpenseDialogProps["expense"];

export function wordsOf({ expense, paid, paying }: Readonly<{ expense: Expense; paid: boolean; paying: boolean }>) {
  if (!expense) return { title: "SpendRecord", ok: "SpendRecordOk", note: "SpendRecordNote" } as const;
  if (paying) return { title: "SpendPayTitle", ok: "SpendPayOk", note: undefined } as const;
  return { title: "SpendEditTitle", ok: "SpendSave", note: paid ? ("SpendEditPaidNote" as const) : undefined } as const;
}

/** What a window is about: the expense, its amount, and the car when it has one. */
export function About({ title, amount, car }: Readonly<{ title: string; amount: string; car?: string }>): ReactNode {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <span className="min-w-0">
        <b className="block text-[1.0625rem]"><bdi>{title}</bdi></b>
        {car && <span className="block text-muted-foreground"><bdi>{car}</bdi></span>}
      </span>
      <b className="text-[1.125rem] tabular-nums"><bdi>{amount}</bdi></b>
    </div>
  );
}

/** Why no amount is named with its currency. Only `off`, a role that does not see it, can go on. */
export const CURRENCY_UNKNOWN = { loading: "SpendCurrencyReading", failed: "SpendCurrencyFailed", off: "SpendCurrencyOff" } as const;

/** The line under the questions: what the button will do, or why that is not said. */
export function WhatWillHappen({ money, draft, expense, paid, supplierBears, asksAmount }: Readonly<{
  money: ReturnType<typeof useExpenseMoney>;
  draft: ExpenseDraft;
  expense: Expense;
  paid: boolean;
  supplierBears: boolean;
  /** Whether the window has a box for the amount. */
  asksAmount: boolean;
}>) {
  const { t } = useLanguage();
  const said = () => {
    if (money.state === "off" && asksAmount) return t("SpendTwoDecimals");
    if (money.state !== "ready") return t(CURRENCY_UNKNOWN[money.state]);
    const amount = amountSoFar(draft, money.code, expense?.amount);
    if (paid || amount === null || draft.source === null) return null;
    // The books round what they take, so an amount this fine is not quoted as leaving. It is not sent either.
    if (draft.source !== "UNPAID" && isTooFine(amount, money.code)) return null;
    const will = interpolate(t(`SpendWill_${draft.source}`), { amount: `${amountInFull(amount, money.code)} ${money.label}` });
    return supplierBears ? `${will} ${t("SpendWillSupplier")}` : will;
  };
  const line = said();
  return line && <p role="status" className="rounded-[14px] bg-(--show-panel) px-4 py-3 font-semibold sm:col-span-full">{line}</p>;
}
