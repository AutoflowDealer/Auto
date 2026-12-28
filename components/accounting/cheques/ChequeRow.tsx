import type { ReactNode } from "react";
import Link from "next/link";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { isClearedChequeReturnDisabled } from "@/lib/clearedChequeReturn";
import { formatMoneyAmount } from "@/lib/moneyDisplay";
import { dueDayKey } from "@/lib/orgBusinessDay";
import { cn } from "@/lib/utils";
import { accountingHref } from "../accountingParts";
import { quietAction } from "../page/parts";
import { dayText, type Said } from "../page/said";
import {
  actsOn, amountOf, chequeAmount, customerOf, dealOf, goesBack, whereIs, whoseCheque, type ChequeAct, type ChequeRow as Cheque,
} from "./chequesView";

export type ChequeShared = Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  /** Absent for someone who may look but not record. */
  onAct?: (act: ChequeAct, cheque: Cheque) => void;
  /** Whether the last step of this cheque has no answer yet. `onAct` does nothing until it has. */
  isWaiting: (cheque: Cheque) => boolean;
  /** May this person open the page of a deal? */
  seesDeals: boolean;
}>;

/** What it was written for: the debt and the car, and the customer where the row is named after a finance company. */
function whatFor(said: Said, cheque: Cheque): string[] {
  const { receivableTitle, vehicleLabel, isFinanceCompanyCheque } = cheque;
  const parts = [isFinanceCompanyCheque ? customerOf(said, cheque) : undefined, receivableTitle, vehicleLabel];
  return [...new Set(parts.filter((part) => part !== undefined))].filter((part) => part !== "");
}

const saleNote = ({ status, invoiceSaleStatus }: Cheque) => {
  if (invoiceSaleStatus !== "CANCELLED") return null;
  if (status === "HELD") return "RetainedCreditChequeCancelledHeld";
  return status === "DEPOSITED" ? "RetainedCreditChequeBecomesCredit" : null;
};

/** What the closed row does not already say. */
function Facts({ cheque, said }: Readonly<{ cheque: Cheque; said: Said }>) {
  const { t, today } = said;
  const { status, isFinanceCompanyCheque, drawerName } = cheque;
  const day = (at: number | undefined) => (at === undefined ? undefined : dayText(said, dueDayKey(at, today.timeZone)));
  const facts: [string, string | undefined][] = [
    ["bank", cheque.bank],
    ["number", cheque.chequeNumber],
    ["date", day(cheque.chequeDate)],
    ["deposited", status === "DEPOSITED" ? undefined : day(cheque.depositedDate)],
    ["returned", status === "RETURNED" ? undefined : day(cheque.returnedAt)],
    ["reason", cheque.returnReason],
    // A drawer that is known is the title of the row.
    ["drawer", isFinanceCompanyCheque && !drawerName?.trim() ? t("ChequesField_noDrawer") : undefined],
    // The figure someone once wrote down. It is not what the cheque is known to say, so it stands only here.
    ["recorded", amountOf(cheque, said.currency) ? undefined : formatMoneyAmount(cheque.amount, "", 3)],
    ["notes", cheque.notes],
  ];
  return (
    <dl className="grid gap-x-8 gap-y-3 @min-[480px]:grid-cols-2 @min-[900px]:grid-cols-4">
      {facts.map(([field, value]) =>
        value ? (
          <div key={field} className="min-w-0">
            <dt className="text-[0.9375rem] text-muted-foreground">{t(`ChequesField_${field}`)}</dt>
            <dd className="font-semibold">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/** What can be recorded about the cheque, and where the rest of it is done. The server decides each one again. */
function Actions({ cheque, orgId, said, onAct, isWaiting, seesDeals }: ChequeShared & Readonly<{ cheque: Cheque }>) {
  const { t } = said;
  const waiting = isWaiting(cheque);
  const acts = onAct ? actsOn(cheque, isClearedChequeReturnDisabled()) : [];
  const deal = cheque.isFinanceCompanyCheque ? dealOf(cheque) : undefined;
  const links: ReactNode[] = [];
  if (deal && seesDeals)
    links.push(
      <Link key="deal" prefetch={false} href={`/${orgId}/applications/${deal}/deal`} className={quietAction}>
        {t("FcOpenDeal")}
      </Link>,
    );
  if (cheque.status === "RETURNED" && !cheque.isFinanceCompanyCheque)
    links.push(
      <Link key="debts" prefetch={false} href={accountingHref(orgId, "dues")} className={quietAction}>
        {t("ChequesDebts")}
      </Link>,
    );
  if (acts.length === 0 && links.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {acts.map((act, index) => (
        <button
          key={act}
          type="button"
          aria-haspopup="dialog"
          aria-label={`${t(`ChequesDo_${act}`)}: ${whoseCheque(said, cheque)}, ${cheque.chequeNumber}`}
          // Not `disabled`: the keyboard comes back to this button when its window is left.
          aria-disabled={waiting || undefined}
          onClick={() => onAct?.(act, cheque)}
          className={cn(index === 0 ? cn(outlineButton, "px-4") : quietAction, waiting && "cursor-not-allowed opacity-60")}
        >
          {t(`ChequesDo_${act}`)}
        </button>
      ))}
      {links}
    </div>
  );
}

/** One cheque: whose it is, what it is for, where it is, and what it is written for. */
export function ChequeRow({ cheque, ...shared }: ChequeShared & Readonly<{ cheque: Cheque }>) {
  const { said } = shared;
  const { t } = said;
  const where = whereIs(said, cheque);
  const note = saleNote(cheque);
  const about = whatFor(said, cheque);
  const waitsForDeal = cheque.isFinanceCompanyCheque && (cheque.status === "HELD" || cheque.status === "DEPOSITED");
  return (
    <div data-cheque={cheque._id}>
      <ClosedRow
        title={whoseCheque(said, cheque)}
        summary={
          <span className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 @min-[760px]:grid @min-[760px]:grid-cols-[minmax(0,1fr)_15rem_9.5rem]">
            <span className="w-full min-w-0 @min-[760px]:w-auto">
              {about.length > 0 && <bdi className="block">{about.join(" · ")}</bdi>}
              {note && <span className="block font-semibold text-(--show-amber-text)">{t(note)}</span>}
              {shared.isWaiting(cheque) && <span className="block font-semibold text-(--show-amber-text)">{t("ChequesUnconfirmed")}</span>}
            </span>
            <span className={cn("font-semibold", where.now && !goesBack(cheque) && "text-(--show-accent-text)")}>{where.words}</span>
            <span className="ms-auto text-end font-extrabold text-foreground">{chequeAmount(said, cheque)}</span>
          </span>
        }
      >
        <Facts cheque={cheque} said={said} />
        {waitsForDeal && <p className="text-muted-foreground">{t("ChequesFinanceRule")}</p>}
        <Actions cheque={cheque} {...shared} />
      </ClosedRow>
    </div>
  );
}
