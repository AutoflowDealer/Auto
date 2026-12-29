/** The lines of the statement: those that are left, and under them those that were matched or skipped. */
import { useState, type ReactNode } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { MinorAmount, MoneyLine, type Tone } from "../page/MoneyLine";
import { quietAction } from "../page/parts";
import type { Said } from "../page/said";
import { amountOf, dayAt, memoOf, MOST_FOUND, nameOf, type Bank, type Found, type LeftLine, type MatchView } from "./matchView";
import type { StatementLine } from "./useMatchReads";

/** A month's statement can hold hundreds of lines. */
const AT_ONCE = 20;

/** What someone may do with a line. An action that is missing has no button. */
export type LineActions = Readonly<{
  onMatch?: (left: LeftLine) => void;
  onSkip?: (line: StatementLine) => void;
  onUndo?: (line: StatementLine) => void;
  onReturned?: (line: StatementLine) => void;
  onRefund?: (line: StatementLine) => void;
}>;
type Common = Readonly<{ bank: Bank; said: Said }>;

/** The first lines, and a button for more. */
function Lines<Item>({ items, said, children }: Readonly<{ items: readonly Item[]; said: Said; children: (item: Item) => ReactNode }>) {
  const [shown, setShown] = useState(AT_ONCE);
  const more = Math.min(AT_ONCE, items.length - shown);
  return (
    <>
      <ul className="border-t">{items.slice(0, shown).map(children)}</ul>
      {more > 0 && (
        <button type="button" onClick={() => setShown(shown + AT_ONCE)} className={cn(outlineButton, "mt-4")}>
          {interpolate(said.t("MatchMore"), { n: more })}
        </button>
      )}
    </>
  );
}

/** How the search for our own movement stands, in a word and in a line under the name. */
function foundWords(found: Found, said: Said): Readonly<{ tone: Tone; words: string; why?: string }> {
  const { t } = said;
  if (found === "reading") return { tone: "quiet", words: t("MatchLooking") };
  if (found === "unread") return { tone: "waiting", words: t("MatchNotLooked") };
  const [first, ...rest] = found;
  if (!first) return { tone: "waiting", words: t("MatchFoundNone"), why: t("MatchFoundNoneWhy") };
  if (found.length >= MOST_FOUND) return { tone: "done", words: interpolate(t("MatchFoundMost"), { n: MOST_FOUND }) };
  if (rest.length > 0) return { tone: "done", words: counted(said, "MatchFound", found.length) };
  return {
    tone: "done",
    words: t("MatchFoundOne"),
    why: interpolate(t("MatchOurs"), { memo: `\u2068${memoOf(said, first)}\u2069`, day: dayAt(said, first.accountingDate) }),
  };
}

function LeftRow({ left, bank, said, onMatch, onSkip, onReturned }: Common & LineActions & Readonly<{ left: LeftLine }>) {
  const { t } = said;
  const { line, found } = left;
  const { tone, words, why } = foundWords(found, said);
  const name = nameOf(said, line);
  const count = Array.isArray(found) ? found.length : 0;
  // Two lines can have the same words: a screen reader hears which one a button is for.
  const of = (action: string) => `${action}: ${name}, ${dayAt(said, line.statementDate)}`;
  return (
    <li className="border-b py-3.5">
      <MoneyLine
        name={name}
        small={<>{dayAt(said, line.statementDate)}{why && <span className="block">{why}</span>}</>}
        state={{ tone, words }}
      >
        <MinorAmount amount={amountOf(bank, line)} said={said} />
      </MoneyLine>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 empty:hidden">
        {onMatch && count > 0 && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={of(t(count === 1 ? "MatchDoOne" : "MatchDoPick"))}
            onClick={() => onMatch(left)}
            className={cn(outlineButton, "px-4")}
          >
            {t(count === 1 ? "MatchDoOne" : "MatchDoPick")}
          </button>
        )}
        {onSkip && (
          <button type="button" aria-haspopup="dialog" aria-label={of(t("MatchDoSkip"))} onClick={() => onSkip(line)} className={quietAction}>
            {t("MatchDoSkip")}
          </button>
        )}
        {onReturned && line.amountMinor > 0 && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={of(t("OpeningRefundRecordBankReturn"))}
            onClick={() => onReturned(line)}
            className={quietAction}
          >
            {t("OpeningRefundRecordBankReturn")}
          </button>
        )}
      </div>
    </li>
  );
}

/** A line that was matched. A returned refund is not undone from here: its own record holds it. */
function DoneRow({ line, bank, said, onUndo, onRefund }: Common & LineActions & Readonly<{ line: StatementLine }>) {
  const { t } = said;
  const name = nameOf(said, line);
  const returned = line.openingDepositRefundReturnEventId !== undefined;
  const act = returned ? onRefund : onUndo;
  const words = t(returned ? "OpeningRefundArchivedRecovery" : "MatchDoUndo");
  return (
    <li className="border-b py-3">
      <MoneyLine name={name} small={dayAt(said, line.statementDate)} state={returned ? { tone: "done", words: t("MatchReturned") } : null}>
        <MinorAmount amount={amountOf(bank, line)} said={said} />
      </MoneyLine>
      {act && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`${words}: ${name}, ${dayAt(said, line.statementDate)}`}
          onClick={() => act(line)}
          className={quietAction}
        >
          {words}
        </button>
      )}
    </li>
  );
}

export function MatchLines({ view: { bank, left, matched, skipped }, said, onRetry, ...actions }: LineActions & Readonly<{
  view: Extract<MatchView, { state: "ready" }>;
  said: Said;
  /** Looks for our movements again. */
  onRetry: () => void;
}>) {
  const { t } = said;
  return (
    <>
      {left.length > 0 && (
        <section aria-labelledby="match-left" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
            <h2 id="match-left" className="text-xl font-extrabold">{t("MatchToDo")}</h2>
            {left.some(({ found }) => found === "unread") && (
              <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                <p className="font-bold text-(--show-amber-text)">{t("MatchNotLooked")}</p>
                <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
              </div>
            )}
          </div>
          <Lines items={left} said={said}>
            {(one) => <LeftRow key={one.line._id} left={one} bank={bank} said={said} {...actions} />}
          </Lines>
        </section>
      )}
      {matched.length + skipped.length > 0 && (
        <ClosedRows>
          {matched.length > 0 && (
            <ClosedRow title={t("MatchDone")} summary={counted(said, "MatchLines", matched.length)}>
              <Lines items={matched} said={said}>
                {(line) => <DoneRow key={line._id} line={line} bank={bank} said={said} {...actions} />}
              </Lines>
            </ClosedRow>
          )}
          {skipped.length > 0 && (
            <ClosedRow title={t("MatchSkipped")} summary={counted(said, "MatchLines", skipped.length)}>
              <Lines items={skipped} said={said}>
                {(line) => (
                  <li key={line._id} className="border-b py-3">
                    <MoneyLine
                      name={nameOf(said, line)}
                      small={
                        <>
                          {dayAt(said, line.statementDate)}
                          {line.ignoreReason && (
                            <span className="block">{interpolate(t("MatchReason"), { reason: `\u2068${line.ignoreReason}\u2069` })}</span>
                          )}
                        </>
                      }
                    >
                      <MinorAmount amount={amountOf(bank, line)} said={said} />
                    </MoneyLine>
                  </li>
                )}
              </Lines>
            </ClosedRow>
          )}
        </ClosedRows>
      )}
    </>
  );
}
