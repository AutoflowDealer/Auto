/** Inside one cost's row: its figures, what stopped it, its corrections, and what can be done about it. */
import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { outlineButton } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { answerOf } from "../page/answers";
import { Fact, facts, MinorAmount } from "../page/MoneyLine";
import type { Said } from "../page/said";
import { OpeningPrepaidRowNotes } from "../prepaidReclassification/OpeningPrepaidReclassification";
import { apart, dayOf, isUnchecked, monthOf, nameOf, whyFailed } from "./prepaidView";
import { TryAgain } from "./TryAgain";
import type { Schedule } from "./usePrepaidReads";

type Row = Readonly<{ orgId: Id<"organizations">; row: Schedule; said: Said }>;
type Answers = {
  failures: FunctionReturnType<typeof api.prepaidExpenses.listOpenFailures>;
  corrections: FunctionReturnType<typeof api.prepaidExpenses.listCorrections>;
};

function Failures({ orgId, row, said }: Row) {
  const { t } = said;
  const scheduleId = row._id;
  const queries = useMemo((): RequestForQueries => ({ failures: { query: api.prepaidExpenses.listOpenFailures, args: { orgId, scheduleId } } }), [orgId, scheduleId]);
  const read = answerOf<Answers, "failures">(useQueries(queries), "failures");
  if (read.state === "loading") return <p className="text-muted-foreground">{t("Loading")}</p>;
  if (read.state !== "ready") return <p className="font-bold text-(--show-amber-text)">{t("AheadFailuresUnread")}</p>;
  // The newest first, and one month can fail more than once: its last try is the one that counts.
  const months = read.data.filter(({ yearMonth }, index, all) => all.findIndex((one) => one.yearMonth === yearMonth) === index);
  return (
    <div>
      <h3 className="font-bold">{t("AheadFailures")}</h3>
      <ul>
        {months.map(({ _id, yearMonth, errorMessage }) => (
          <li key={_id}>{monthOf(said, yearMonth)}: <bdi>{whyFailed(said, errorMessage)}</bdi></li>
        ))}
      </ul>
    </div>
  );
}

function History({ orgId, row, said }: Row) {
  const { t } = said;
  const scheduleId = row._id;
  const queries = useMemo((): RequestForQueries => ({ corrections: { query: api.prepaidExpenses.listCorrections, args: { orgId, scheduleId } } }), [orgId, scheduleId]);
  const read = answerOf<Answers, "corrections">(useQueries(queries), "corrections");
  const amount = (minor: number) => <MinorAmount amount={{ minor, currency: row.currency }} said={said} />;
  return (
    <div className="space-y-3">
      <h3 className="font-bold">{t("AheadHistory")}</h3>
      {read.state === "loading" && <p className="text-muted-foreground">{t("Loading")}</p>}
      {read.state === "failed" && <p className="font-bold text-(--show-amber-text)">{t("AheadHistoryUnread")}</p>}
      {read.state === "ready" && read.data.length === 0 && <p className="text-muted-foreground">{t("AheadHistoryNone")}</p>}
      {read.state === "ready" && read.data.map((one) => (
        <div key={one._id} data-correction={one._id} className="border-s-2 ps-4">
          <p className="mb-1 font-semibold">{dayOf(said, one.createdAt)}</p>
          <dl className={facts}>
            {one.refundMinor > 0 && <Fact name={t("AheadCameBack")}>{amount(one.refundMinor)}</Fact>}
            {(one.refundTaxMinor ?? 0) > 0 && <Fact name={t("AheadItsTax")}>{amount(one.refundTaxMinor ?? 0)}</Fact>}
            {one.writeOffMinor > 0 && <Fact name={t("AheadWrittenOff")}>{amount(one.writeOffMinor)}</Fact>}
            {one.newTermMonths !== one.previousTermMonths && (
              <Fact name={t("AheadTerm")}>{interpolate(t("AheadTermChanged"), { from: one.previousTermMonths, to: one.newTermMonths })}</Fact>
            )}
            {one.reference && <Fact name={t("AheadReference")}><bdi>{one.reference}</bdi></Fact>}
            <Fact name={t("AheadWhy")}><bdi>{one.reason}</bdi></Fact>
          </dl>
        </div>
      ))}
    </div>
  );
}

/** The notes of a cost from before the system are shared with their own windows; here they take this page's sizes. */
const openingLook =
  "[&>span]:text-[0.9375rem] [&_button]:h-auto [&_button]:min-h-11 [&_button]:max-w-full [&_button]:rounded-full [&_button]:px-5 [&_button]:py-2 [&_button]:text-base [&_button]:whitespace-normal [&_button]:font-bold [&_dl]:text-[0.9375rem] [&_output]:text-[0.9375rem] [&_p]:text-[0.9375rem]";

const CORRECT_WORDS = { underWay: "AheadSeeUnderWay", unanswered: "AheadSeeUnanswered" } as const;

export function CostDetails({ orgId, row, said, manages, held, onCorrect }: Row & Readonly<{
  manages: boolean;
  /** Set while a correction of it was sent and has no clear answer. Its window opens whatever became of the cost. */
  held: "underWay" | "unanswered" | undefined;
  onCorrect: (row: Schedule) => void;
}>) {
  const { t } = said;
  const correctWords = t(held ? CORRECT_WORDS[held] : "AheadCorrect");
  const amount = (minor: number) => <MinorAmount amount={{ minor, currency: row.currency }} said={said} />;
  const stuck = row.pendingMinor > 0 || row.failedMinor > 0 || row.pendingCorrectionMinor > 0 || row.failedCorrectionMinor > 0;
  const corrects = row.status === "ACTIVE" && row.correctionAllowed;
  return (
    <>
      {isUnchecked(row) && <p className="font-semibold text-(--show-amber-text)">{t("AheadUncheckedNote")}</p>}
      <dl className={facts}>
        <Fact name={t("AheadTotal")}>{amount(row.totalMinor)}</Fact>
        <Fact name={t("AheadDone")}>{amount(row.recognizedMinor)}</Fact>
        {/* What a stopped cost had left was refunded or written off: nothing of it is still to be counted. */}
        {row.status === "ACTIVE" && row.remainingMinor !== null && <Fact name={t("AheadRemains")}>{amount(row.remainingMinor)}</Fact>}
        {row.lastRecognizedYearMonth && <Fact name={t("AheadLastMonth")}>{monthOf(said, row.lastRecognizedYearMonth)}</Fact>}
        <Fact name={t("AheadInBooks")}>{amount(row.postedMinor)}</Fact>
        {row.pendingMinor > 0 && <Fact name={t("AheadOnItsWay")}>{amount(row.pendingMinor)}</Fact>}
        {row.failedMinor > 0 && <Fact name={t("AheadNotIn")}>{amount(row.failedMinor)}</Fact>}
        {row.pendingCorrectionMinor > 0 && <Fact name={t("AheadFixOnItsWay")}>{amount(row.pendingCorrectionMinor)}</Fact>}
        {row.failedCorrectionMinor > 0 && <Fact name={t("AheadFixNotIn")}>{amount(row.failedCorrectionMinor)}</Fact>}
      </dl>
      {row.openFailureCount > 0 && <Failures orgId={orgId} row={row} said={said} />}
      {row.sourceKind === "OPENING" && <div className={openingLook}><OpeningPrepaidRowNotes schedule={row} /></div>}
      <div className="flex flex-wrap items-start gap-2.5 empty:hidden">
        {manages && row.openFailureCount > 0 && <TryAgain orgId={orgId} row={row} what="months" said={said} />}
        {manages && stuck && <TryAgain orgId={orgId} row={row} what="books" said={said} />}
        {manages && (corrects || held) && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${correctWords}: ${apart(nameOf(said, row))}`}
            onClick={() => onCorrect(row)}
            className={outlineButton}
          >
            {correctWords}
          </button>
        )}
      </div>
      {!manages && corrects && <p className="text-muted-foreground">{t("AheadOnlyAccountant")}</p>}
      <History orgId={orgId} row={row} said={said} />
    </>
  );
}
