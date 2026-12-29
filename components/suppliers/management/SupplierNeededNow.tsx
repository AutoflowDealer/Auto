import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { CalmLine, StatusPanel, withValues } from "@/components/page-kit/StatusPanel";
import { mainButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { isLate, KIND_KEY, type StatementRow, type StatementSide, type SupplierStatementData } from "./SupplierOpenAccounts";
import { dueDayText, minorText } from "./supplierMoney";

const SENTENCE = "supplier-now";
type Shown = Readonly<{ statement: SupplierStatementData; said: Wording; today: string; mayPay: boolean; onPay: (row: StatementRow) => void }>;

const byDay = (row: StatementRow) => `${isLate(row) ? 0 : 1}${row.dueDate ?? "9999"}`;
/** Late ones first, then by due day. One without a day comes last. */
const firstOf = (rows: readonly StatementRow[]) =>
  rows.reduce<StatementRow | null>((first, row) => (first && byDay(first) <= byDay(row) ? first : row), null);
const inDispute = (row: StatementRow) => row.disputedMinor > 0;

/** What is late in one currency and not in dispute, from the rows of a side that was read whole. */
const lateIn = ({ rows }: StatementSide, currency: string) =>
  rows.reduce((sum, row) => (row.currency === currency && isLate(row) && !inDispute(row) ? sum + row.outstandingMinor : sum), 0);

/** The amounts that may be paid from this page: read whole, and not in dispute. */
export const payableRows = ({ payable }: SupplierStatementData) => (payable.complete ? payable.rows.filter((row) => !inDispute(row)) : []);

function WeOwe({ statement: { payable }, said, today, mayPay, onPay, first }: Shown & Readonly<{ first: StatementRow }>) {
  const { t, locale } = said;
  // The server's totals include what is in dispute, so what can be paid is added up from its own rows, read whole.
  const mayBePaid = payable.rows.filter((row) => !inDispute(row));
  const mine = mayBePaid.filter(({ currency }) => currency === first.currency);
  // `first` is a late one whenever any that can be paid is late.
  const late = isLate(first);
  const meant = late ? mine.filter(isLate) : mine;
  const amount = minorText(meant.reduce((sum, row) => sum + row.outstandingMinor, 0), first.currency, locale);
  // Days and a due day are said only where they are true of the whole amount in the sentence.
  const days = meant.every(({ daysOverdue }) => daysOverdue === first.daysOverdue) ? first.daysOverdue : null;
  const undated = mine.filter(({ daysOverdue }) => daysOverdue === null).length;
  // An amount without a recorded due date is not known to be on time.
  const onTime = payable.rows.every(({ daysOverdue }) => daysOverdue !== null && daysOverdue <= 0);
  const owe = t(mine.length === 1 && first.dueDate ? "SupOneOweBy" : "SupOneOwe");
  const inOrder = mayBePaid.every(({ daysOverdue }) => daysOverdue !== null);
  const sentence = late
    ? days === null ? t("SupOneLate") : counted(said, "SupOneLateDays", days, { amount: "{amount}" })
    : onTime ? `${t("SupNotLate")} ${owe}` : owe;
  return (
    <StatusPanel
      id={SENTENCE}
      turn={late ? t("SupTurn") : inOrder && t("SupTurnNext")}
      sentence={sentence}
      values={{ amount, ...(first.dueDate && { date: dueDayText(first.dueDate, today, locale) }) }}
    >
      {!late && undated > 0 && <p className="mb-4 text-muted-foreground">{t(undated === mine.length ? "SupNoDay" : "SupSomeNoDay")}</p>}
      {payable.totals.filter(({ disputedMinor }) => disputedMinor > 0).map(({ currency, disputedMinor }) => (
        <p key={currency} className="mb-4 font-bold">
          {interpolate(t("SupAlsoDispute"), { amount: minorText(disputedMinor, currency, locale) })}
        </p>
      ))}
      {mayPay ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <button type="button" onClick={() => onPay(first)} className={cn(mainButton, "max-sm:w-full")}>
            {interpolate(t("SupPay"), { amount: minorText(first.outstandingMinor, first.currency, locale) })}
          </button>
          <p className="text-muted-foreground">
            {withValues(t("SupPayFor"), { about: first.context?.source?.label || t(KIND_KEY[first.kind]) })}
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground">{t("SupPayElsewhere")}</p>
      )}
    </StatusPanel>
  );
}

function TheyOwe({ statement: { receivable }, said }: Shown) {
  const { t, locale } = said;
  const late = receivable.totals.find(({ currency }) => lateIn(receivable, currency) > 0);
  const total = late ?? receivable.totals[0];
  const text = (minor: number) => (total ? minorText(minor, total.currency, locale) : "");
  return (
    <StatusPanel
      id={SENTENCE}
      sentence={t(late ? "SupTheyLate" : "SupTheyOwe")}
      values={{ amount: text(late ? lateIn(receivable, late.currency) : total?.grossMinor ?? 0) }}
    >
      {!late && total && total.disputedMinor > 0 && <p className="mb-4 font-bold">{interpolate(t("SupTheirDispute"), { amount: text(total.disputedMinor) })}</p>}
      <p className="text-muted-foreground">{t("SupReceiveWhere")}</p>
    </StatusPanel>
  );
}

/** What has to happen with this supplier now, with the one button that does it. */
export function SupplierNeededNow(props: Shown) {
  const { statement: { payable, receivable }, said: { t }, mayPay } = props;
  const partly = (note: string | null) => (
    <StatusPanel id={SENTENCE} sentence={t("SupPartly")}>{note && <p className="text-muted-foreground">{t(note)}</p>}</StatusPanel>
  );
  if (!payable.complete) return partly(mayPay ? "SupPartlyNote" : null);
  if (payable.rows.length > 0) {
    const first = firstOf(payable.rows.filter((row) => !inDispute(row)));
    if (!first) return <StatusPanel id={SENTENCE} sentence={t("SupOneDispute")}>{null}</StatusPanel>;
    return <WeOwe {...props} first={first} />;
  }
  if (!receivable.complete) return partly(null);
  if (receivable.rows.length > 0) return <TheyOwe {...props} />;
  return <CalmLine>{t("SupNothing")}</CalmLine>;
}

function Figure({ name, side, said, dark }: Readonly<{ name: string; side: StatementSide; said: Wording; dark?: boolean }>) {
  const { t, locale } = said;
  const soft = dark ? "text-(--show-cash-soft)" : "text-muted-foreground";
  const amount = (minor: number, currency: string) => minorText(minor, currency, locale);
  return (
    <div className={cn("min-w-0 rounded-[18px] p-5 [overflow-wrap:anywhere]", dark ? "bg-(--show-cash) text-(--show-page)" : "border")}>
      <dt className={soft}>{name}</dt>
      {!side.complete && <dd className="text-xl font-extrabold">{t("SupUnknown")}</dd>}
      {side.complete && side.totals.length === 0 && <dd className="text-xl font-extrabold">{t("SupNone")}</dd>}
      {side.complete && side.totals.map(({ currency, grossMinor, overdueMinor, disputedMinor }) => (
        <dd key={currency}>
          <span className="block text-2xl font-extrabold"><bdi>{amount(grossMinor, currency)}</bdi></span>
          {overdueMinor > 0 && <span className={cn("block text-[0.9375rem]", soft)}>{interpolate(t("SupLatePart"), { amount: amount(overdueMinor, currency) })}</span>}
          {disputedMinor > 0 && <span className={cn("block text-[0.9375rem]", soft)}>{interpolate(t("SupInDispute"), { amount: amount(disputedMinor, currency) })}</span>}
        </dd>
      ))}
    </div>
  );
}

/** The two sides of the account as the server totals them, each currency by itself. An amount can be late and in dispute. */
export function SupplierFigures({ statement: { payable, receivable }, said }: Pick<Shown, "statement" | "said">) {
  const { t } = said;
  return (
    <section aria-label={t("SupShort")}>
      <dl className="grid gap-3 @min-[520px]:grid-cols-2">
        <Figure name={t("SupOwe")} side={payable} said={said} dark />
        <Figure name={t("SupOwed")} side={receivable} said={said} />
      </dl>
    </section>
  );
}
