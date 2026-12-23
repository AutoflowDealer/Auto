"use client";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { CarShape, carShapeFor, type CarTone } from "@/components/page-kit/CarShape";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { Facts } from "@/components/tasks/TaskList";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import type { QuoteDialog } from "./QuoteDialogs";
import { daysSince, stoppedBy, titleOf, type OlderQuote, type OpenQuote, type QuoteAccess, type Step } from "./quoteWords";

export type RowContext = Readonly<{
  orgId: Id<"organizations">;
  wording: Wording;
  access: QuoteAccess;
  /** When the page opened. Ages are whole days, so they need no clock of the dealership's. */
  now: number;
  /** An amount in the currency the quotes were read with. */
  price: (amount: number) => string;
  /** Rows of more than one person say which are this person's own. */
  named: boolean;
  open: (dialog: QuoteDialog) => void;
  sell: (quote: OpenQuote) => void;
  print: (quote: OpenQuote) => void;
  /** The quote whose file is being made. */
  printing: Id<"quotes"> | null;
}>;

const DIALOG_OF: Partial<Record<Step, QuoteDialog["kind"]>> = {
  SEND: "send",
  CUSTOMER_ANSWER: "yes",
  START_APPLICATION: "start",
  MAKE_DEAL: "deal",
  CLOSE: "close",
};

/** The one thing to do with the quote now, for a person who may do it. */
export function StepButton({ quote, context, main }: Readonly<{ quote: OpenQuote; context: RowContext; main?: boolean }>) {
  const { t } = context.wording;
  if (stoppedBy(quote, context.access)) return null;
  const kind = DIALOG_OF[quote.step];
  const label = t(`QuoDo${quote.step}`);
  return (
    <button
      type="button"
      aria-haspopup={kind && "dialog"}
      aria-label={`${label}: ${titleOf(quote, t)}`}
      onClick={() => (kind ? context.open({ kind, quote }) : context.sell(quote))}
      className={main ? mainButton : outlineButton}
    >
      {label}
    </button>
  );
}

/** On a wide page every row's button takes the same room, so the prices line up. */
export const actionSlot = "flex empty:hidden @min-[760px]:w-52 @min-[760px]:justify-end @min-[760px]:empty:flex";

/** The car first, then who and how. A person who may not see cars gets the customer first. */
export function Card({ quote, context, tone, mark, line }: Readonly<{
  quote: OpenQuote | OlderQuote;
  context: RowContext;
  tone: CarTone;
  mark?: ReactNode;
  /** One sentence under the facts. */
  line?: ReactNode;
}>) {
  const { wording, now, named, price } = context;
  const { t } = wording;
  return (
    <span className="flex min-w-0 flex-1 items-start gap-3">
      <span aria-hidden className="mt-1.5 hidden w-14 shrink-0 @min-[420px]:block">
        <CarShape shape={carShapeFor({ make: "", model: quote.vehicle ?? "" })} tone={tone} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="font-bold group-hover:underline">
            <bdi>{titleOf(quote, t)}</bdi>
            {!!quote.moreVehicles && <> + {counted(wording, "QuoCarsMore", quote.moreVehicles)}</>}
          </span>
          <span className="font-bold">
            <span className="sr-only">{t("QuoCarPrice")}: </span>
            <bdi>{price(quote.price)}</bdi>
          </span>
        </span>
        <span className="block text-sm text-muted-foreground">
          <Facts
            facts={[
              mark,
              named && quote.mine && <b className="text-foreground">{t("QuoYours")}</b>,
              quote.vehicle && <bdi>{quote.customerName ?? t("QuoNoCustomer")}</bdi>,
              t(quote.financed ? "QuoFinanced" : "QuoCash"),
              counted(wording, "QuoAge", daysSince(quote.createdAt, now)),
            ]}
          />
        </span>
        {line && <span className="block text-sm">{line}</span>}
      </span>
    </span>
  );
}

export function PrintButton({ quote, context, className }: Readonly<{
  quote: OpenQuote;
  context: Pick<RowContext, "wording" | "print" | "printing">;
  className?: string;
}>) {
  const { t } = context.wording;
  const mine = context.printing === quote.quoteId;
  return (
    <button
      type="button"
      // Not `disabled`: the keyboard would lose its place when the file is ready.
      aria-disabled={context.printing !== null}
      onClick={() => context.printing === null && context.print(quote)}
      className={cn(outlineButton, "aria-disabled:opacity-70", className)}
    >
      {t(mine ? "QuoPrinting" : "QuoPrint")}
    </button>
  );
}

/** Why there is no button, or what stands in the way. */
function StopNote({ quote, context }: Readonly<{ quote: OpenQuote; context: RowContext }>) {
  const { wording, access, orgId, now } = context;
  const { t } = wording;
  const stop = stoppedBy(quote, access);
  if (stop === "ROLE") return <p>{t("QuoSellerOnly")}</p>;
  if (stop === "CUSTOMER") return <p>{t("QuoCustomerGone")}</p>;
  if (stop !== "DEPOSIT") return null;
  return (
    <>
      <p>
        {quote.since !== undefined && `${counted(wording, "QuoAsked", daysSince(quote.since, now))}. `}
        {t("QuoDepositNote")}
      </p>
      {access.deposits && (
        <Link prefetch={false} href={`/${orgId}/approvals`} className={cn(outlineButton, "w-fit")}>
          {t("QuoSeeDeposits")}
        </Link>
      )}
    </>
  );
}

/** The text opens what else can be done; the next step stays beside it. */
export function QuoteRow({ quote, context }: Readonly<{ quote: OpenQuote; context: RowContext }>) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const { access, wording, open } = context;
  const { t } = wording;
  const printable = access.vehicles && access.customers && quote.customerId !== undefined && quote.step !== "CLOSE";
  const refusable = quote.step !== "CLOSE" && quote.step !== "CONFIRM_DEPOSIT";
  return (
    <li className="border-b py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          aria-expanded={shown}
          aria-controls={id}
          onClick={() => setShown(!shown)}
          className="group flex min-h-11 min-w-0 flex-[1_1_340px] items-start gap-2 rounded-lg text-start [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--show-accent-text)"
        >
          <Card
            quote={quote}
            context={context}
            tone={quote.waitingOn === "US" ? "sold" : "waiting"}
            line={t(`QuoStep${quote.step}`)}
          />
          <ChevronDown
            aria-hidden
            className={cn("mt-1 size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", shown && "rotate-180")}
          />
        </button>
        <div className={actionSlot}>
          <StepButton quote={quote} context={context} />
        </div>
      </div>
      <div id={id} hidden={!shown} className="space-y-3 pb-2 pt-3">
        {shown && (
          <>
            <StopNote quote={quote} context={context} />
            <div className="flex flex-wrap gap-2.5">
              {quote.step === "CUSTOMER_ANSWER" && (
                <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "send", quote })} className={outlineButton}>
                  {t("QuoSendAgain")}
                </button>
              )}
              {printable && <PrintButton quote={quote} context={context} />}
              {refusable && (
                <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "no", quote })} className={outlineButton}>
                  {t("QuoSaidNo")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  );
}
