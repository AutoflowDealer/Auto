import { counted } from "@/components/dashboard/showroom/wording";
import { CalmLine, StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { TodoRow } from "@/components/page-kit/TodoRow";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { RowShared } from "./ExpenseRow";
import { carWord, dayOf, isUnpaid, ordered, type Expense } from "./expenseView";

const SHOWN = 5;

/** What is recorded and not paid yet, the oldest first. "Nothing waits" is said only when everything was read. */
export function ExpenseWaiting({ rows, whole, seesCars, onShowAll, said, may, onAct }: Omit<RowShared, "orgId"> & Readonly<{
  rows: readonly Expense[];
  whole: boolean;
  seesCars: boolean;
  onShowAll: () => void;
}>) {
  const { t } = said;
  const waiting = ordered(rows.filter(isUnpaid), "oldest");
  if (waiting.length === 0) {
    if (whole) return rows.length > 0 ? <CalmLine>{t(seesCars ? "SpendCalm" : "SpendCalmSome")}</CalmLine> : null;
    return <p className={cn(panel, "px-5 py-3.5 font-bold")}>{t("SpendWaitingUnread")}</p>;
  }
  return (
    <StatusPanel
      id="spend-waiting"
      turn={t("SpendWaitingName")}
      sentence={whole ? counted(said, "SpendWaiting", waiting.length) : interpolate(t("SpendWaitingLeast"), { n: waiting.length })}
    >
      <ul>
        {waiting.slice(0, SHOWN).map((expense) => (
          <TodoRow
            key={expense._id}
            title={<bdi>{expense.title}</bdi>}
            detail={
              <>
                {interpolate(t("SpendSince"), { day: dayOf(said, expense.date) })} · <bdi>{carWord(said, expense)}</bdi>
              </>
            }
            picture={<span className="block font-extrabold"><bdi>{said.money(expense.amount)}</bdi></span>}
            action={may.edit ? { label: t("SpendPay"), onPress: () => onAct("pay", expense) } : undefined}
          />
        ))}
      </ul>
      {!may.edit && <p className="mt-4 text-[0.9375rem] text-muted-foreground">{t("SpendWaitingOthers")}</p>}
      {waiting.length > SHOWN && (
        <button type="button" onClick={onShowAll} className={cn(outlineButton, "mt-4")}>
          {t("SpendWaitingAll")}
        </button>
      )}
    </StatusPanel>
  );
}
