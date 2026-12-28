import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { interpolate } from "@/lib/i18n/interpolate";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { money, type Debt, type DebtAct, type OnAct, type Said, type When } from "./duesView";

/** A quiet button or link beside the outlined one. */
export const quietAction =
  "inline-flex min-h-11 items-center rounded-lg px-1 font-semibold underline decoration-(--show-pill-hover)/40 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";

/** Around <DebtLine>s. Its lines keep the same columns, so one with a button makes room for buttons in all of them. */
export function DebtList({ children }: Readonly<{ children: ReactNode }>) {
  return <ul className="group/debts divide-y">{children}</ul>;
}

/** One debt: what it is for, when it is due, how much is left, and what can be done about it. */
export function DebtLine({ title, about, when, state, amount, original, said, children }: Readonly<{
  title: ReactNode;
  about: readonly (string | null | undefined)[];
  when: When;
  /** Its stored status in words, where the list mixes settled debts with open ones. */
  state?: string;
  amount: number;
  /** What it was at first. Said when some of it was paid. */
  original?: number;
  said: Said;
  /** The buttons, or where it is paid instead. */
  children?: ReactNode;
}>) {
  const parts = [...new Set(about.filter((part) => typeof part === "string" && part !== ""))];
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 py-4 [overflow-wrap:anywhere] @min-[640px]:grid-cols-[minmax(0,1fr)_10rem_7.5rem] @min-[1000px]:items-center @min-[1000px]:group-has-[[data-acts]]/debts:grid-cols-[minmax(0,1fr)_10rem_7.5rem_30rem]">
      <div className="min-w-0">
        <p className="font-bold">{title}</p>
        {parts.length > 0 && (
          <p className="text-[0.9375rem] text-muted-foreground">
            {parts.map((part, index) => (
              <Fragment key={part}>
                {index > 0 && " · "}
                <bdi>{part}</bdi>
              </Fragment>
            ))}
          </p>
        )}
      </div>
      <div className="col-start-1 @min-[640px]:col-start-auto">
        {state && <p className="font-semibold">{state}</p>}
        <p className={cn(when.late ? "font-bold text-(--show-accent-text)" : state && "text-[0.9375rem] text-muted-foreground")}>{when.words}</p>
        {when.day && <p className="text-[0.9375rem] text-muted-foreground">{when.day}</p>}
      </div>
      <div className="col-start-2 row-start-1 text-end @min-[640px]:col-start-auto @min-[640px]:row-start-auto">
        <p className="font-extrabold">{money(said, amount)}</p>
        {original !== undefined && original !== amount && (
          <p className="text-[0.9375rem] text-muted-foreground">
            {interpolate(said.t("DuesOf"), { amount: money(said, original) })}
          </p>
        )}
      </div>
      {children && <div data-acts className="col-span-full mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 @min-[1000px]:col-auto @min-[1000px]:mt-0 @min-[1000px]:justify-end">{children}</div>}
    </li>
  );
}

export const customerHref = (orgId: string, customerId: string) => `/${orgId}/customers/${customerId}`;

/** Instead of a payment button: what a sale left to pay is recorded on the sale's own deal. */
export function PaidFromDeal({ customerHref: href, said: { t } }: Readonly<{
  /** Absent for someone who may not see customers. */
  customerHref?: string;
  said: Said;
}>) {
  return (
    <>
      <span className="text-[0.9375rem] text-muted-foreground">{t("DuesInvoiceWhere")}</span>
      {href && (
        <Link prefetch={false} href={href} className={quietAction}>
          {t("DuesOpenCustomer")}
        </Link>
      )}
    </>
  );
}

/** What can be recorded about one debt. The server decides each one again. */
export function DebtActions({ debt, acts, onAct, said: { t } }: Readonly<{
  debt: Debt;
  acts: readonly DebtAct[];
  onAct: OnAct;
  said: Said;
}>) {
  return acts.map((act) => (
    <button
      key={act}
      type="button"
      aria-haspopup="dialog"
      aria-label={`${t(`DuesDo_${act}`)}: ${debt.title}, ${debt.customerName}`}
      onClick={() => onAct(act, debt)}
      className={act === "payment" ? cn(outlineButton, "px-4") : quietAction}
    >
      {t(`DuesDo_${act}`)}
    </button>
  ));
}
