import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { accountingHref } from "@/components/accounting/accountingParts";
import { counted } from "@/components/dashboard/showroom/wording";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { carWord, dayOf, isUnpaid, kindWord, type Expense, type Said } from "./expenseView";

export type Act = "edit" | "pay" | "delete";
export type RowShared = Readonly<{
  orgId: string;
  said: Said;
  /** What this person may do. The server checks each again. */
  may: Readonly<{ edit: boolean; remove: boolean; seeSpread: boolean }>;
  onAct: (act: Act, expense: Expense) => void;
}>;

export const quietLink =
  "inline-flex min-h-11 items-center rounded-lg font-semibold underline decoration-(--show-pill-hover)/40 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";

/** The state in a word, with its colour. */
function State({ expense, said: { t } }: Readonly<{ expense: Expense; said: Said }>) {
  return isUnpaid(expense) ? (
    <span className="font-semibold text-(--show-amber-text)">{t("SpendUnpaid")}</span>
  ) : (
    <span className="font-semibold text-[#2c664c] dark:text-[#93d3b2]">{t("SpendPaid")}</span>
  );
}

/** What the server knows about one expense, a question and its answer on each line. */
function factsOf(expense: Expense, { orgId, said, may }: RowShared): [question: string, answer: ReactNode][] {
  const { t } = said;
  const unpaid = isUnpaid(expense);
  const stored = (text: string | null | undefined) => (text?.trim() ? <bdi>{text}</bdi> : t("SpendNotWritten"));
  const facts: [string, ReactNode][] = [[t(unpaid ? "SpendToUnpaid" : "SpendTo"), stored(expense.vendor)]];
  if (!unpaid) facts.push([t("SpendHow"), expense.paymentMethod ? t(`SpendFrom_${expense.paymentMethod}`) : t("SpendNotWritten")]);
  if (!unpaid || expense.payerId) facts.push([t("SpendWho"), stored(expense.payerName)]);
  if (expense.vehicleId) facts.push([t("SpendForCar"), stored(expense.vehicleSummary)]);
  if (expense.taxAmount) facts.push([t("SpendTax"), <bdi key="tax">{said.money(expense.taxAmount)}</bdi>]);
  if (expense.isPrepaid && expense.amortizationMonths)
    facts.push([
      t("SpendMonths"),
      <span key="months" className="flex flex-wrap items-center gap-x-4">
        {counted(said, "SpendMonths", expense.amortizationMonths)}
        {may.seeSpread && (
          <Link prefetch={false} href={accountingHref(orgId, "prepaid")} className={quietLink}>
            {t("SpendSeeSpread")}
          </Link>
        )}
      </span>,
    ]);
  if (expense.costBearer === "SUPPLIER") facts.push([t("SpendBears"), t("SpendBearsSupplier")]);
  if (expense.notes?.trim()) facts.push([t("SpendNote"), <span key="note" dir="auto" className="block whitespace-pre-line">{expense.notes}</span>]);
  return facts;
}

/** One expense: what it was for, its state and its amount. Opened, everything known about it and what can be done. */
export function ExpenseRow({ expense, marked, ...shared }: RowShared & Readonly<{
  expense: Expense;
  /** The address names it: it opens, and is marked for a moment. */
  marked: boolean;
}>) {
  const { said, may, onAct } = shared;
  const { t } = said;
  const [open, setOpen] = useState(marked);
  const [wasMarked, setWasMarked] = useState(marked);
  if (marked !== wasMarked) {
    setWasMarked(marked);
    if (marked) setOpen(true);
  }
  const unpaid = isUnpaid(expense);
  return (
    <li id={`row-${expense._id}`} aria-current={marked || undefined} className="scroll-mt-24 border-b">
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group/row">
        <summary
          className={cn(
            "grid min-h-14 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_1.25rem] items-center gap-x-3 gap-y-0.5 rounded-lg px-1 py-3 transition-colors motion-reduce:transition-none [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-(--show-accent-text) [&::-webkit-details-marker]:hidden @min-[640px]:grid-cols-[minmax(0,1fr)_7.5rem_9.5rem_1.25rem]",
            marked && "bg-(--show-panel)",
          )}
        >
          <span className="min-w-0">
            <span className="block text-[1.0625rem] font-bold leading-snug"><bdi>{expense.title}</bdi></span>{" "}
            <span className="block text-[0.9375rem] text-muted-foreground">
              {dayOf(said, expense.date)} · {kindWord(said, expense)} · <bdi>{carWord(said, expense)}</bdi>
            </span>
          </span>{" "}
          <span className="col-start-1 row-start-2 text-[0.9375rem] @min-[640px]:col-start-2 @min-[640px]:row-start-1">
            <State expense={expense} said={said} />
          </span>{" "}
          <span className="col-start-2 row-start-1 text-end font-extrabold @min-[640px]:col-start-3">
            <bdi>{said.money(expense.amount)}</bdi>
          </span>
          <ChevronDown
            aria-hidden
            className="col-start-3 row-start-1 size-5 text-muted-foreground transition-transform group-open/row:rotate-180 motion-reduce:transition-none @min-[640px]:col-start-4"
          />
        </summary>
        {open && (
          <div className="space-y-4 px-1 pb-6 pt-1 [overflow-wrap:anywhere]">
            <dl className="grid gap-x-9 gap-y-3 border-s-2 border-(--show-pill) ps-4 @min-[640px]:grid-cols-2">
              {factsOf(expense, shared).map(([question, answer]) => (
                <div key={question} className="min-w-0">
                  <dt className="text-[0.9375rem] text-muted-foreground">{question}</dt>
                  <dd className="font-semibold">{answer}</dd>
                </div>
              ))}
            </dl>
            {(may.edit || may.remove) && (
              <div className="flex flex-wrap gap-2.5">
                {unpaid && may.edit && (
                  <button type="button" aria-haspopup="dialog" onClick={() => onAct("pay", expense)} className={outlineButton}>
                    {t("SpendPay")}
                  </button>
                )}
                {may.edit && (
                  <button type="button" aria-haspopup="dialog" onClick={() => onAct("edit", expense)} className={outlineButton}>
                    {t("SpendEdit")}
                  </button>
                )}
                {may.remove && (
                  <button type="button" aria-haspopup="dialog" onClick={() => onAct("delete", expense)} className={outlineButton}>
                    {t("SpendDelete")}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </details>
    </li>
  );
}
