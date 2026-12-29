/** The top of the page: what is missing, failed or waiting, and whose turn it is. */
import Link from "next/link";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, skeletonBar } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { openRow, quietAction } from "../page/parts";
import type { Said } from "../page/said";
import type { PrepaidView } from "./prepaidView";
import { TryAgain } from "./TryAgain";
import type { ReadName } from "./usePrepaidReads";

/** Where a cost is in the list, for the button that opens it. */
export const rowId = (id: string) => `ahead-${id}`;

export function PrepaidNow({ view, orgId, said, manages, opensExpenses, onCount, onAskAgain }: Readonly<{
  view: PrepaidView;
  orgId: Id<"organizations">;
  said: Said;
  manages: boolean;
  /** This person may open the expenses, where such a cost is recorded. */
  opensExpenses: boolean;
  onCount: () => void;
  onAskAgain: (names: readonly ReadName[]) => void;
}>) {
  const { t } = said;
  const { headline, lines, broken, due, missing } = view;
  const [first] = broken;
  // With nothing due it is only a check: what the server says is due can be behind when a month begins.
  const countButton = (look: string) => (
    <button type="button" aria-haspopup="dialog" onClick={onCount} className={look}>{t(due.length > 0 ? "AheadCount" : "AheadCheck")}</button>
  );
  const canCount = manages && view.rows.some(({ status }) => status === "ACTIVE");
  return (
    <StatusPanel id="prepaid-status" turn={view.turn} calm={view.calm} sentence={view.sentence} values={view.values}>
      <div role="status" className="empty:hidden">
        {headline === "reading" && (
          <div aria-hidden className="space-y-4">
            <div className={cn(skeletonBar, "h-4 w-4/5")} />
            <div className={cn(skeletonBar, "h-4 w-3/5")} />
          </div>
        )}
      </div>
      {view.note && <p className="text-muted-foreground">{view.note}</p>}
      {lines.length > 0 && (
        <ul className={cn("space-y-1.5 [overflow-wrap:anywhere]", view.note && "mt-4")}>
          {lines.map(({ key, words, ask }) => (
            <li key={key} className="flex flex-wrap items-center gap-x-4">
              <span>{words}</span>
              {ask && ask !== "count" && (
                <button type="button" onClick={() => onAskAgain([ask])} className={quietAction}>{t("WorkRetry")}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6 flex flex-wrap items-start gap-2.5 empty:hidden">
        {headline === "unread" && (
          <button type="button" onClick={() => onAskAgain(["schedules"])} className={outlineButton}>{t("WorkRetry")}</button>
        )}
        {headline === "none" && opensExpenses && (
          <Link prefetch={false} href={`/${orgId}/expenses`} className={mainButton}>{t("AheadOpenExpenses")}</Link>
        )}
        {manages && first && broken.length === 1 && (
          <TryAgain key={first._id} main orgId={orgId} row={first} what={first.openFailureCount > 0 ? "months" : "books"} said={said} />
        )}
        {manages && first && broken.length > 1 && (
          <button type="button" onClick={() => openRow(document.getElementById(rowId(first._id)))} className={mainButton}>{t("AheadOpenFirst")}</button>
        )}
        {canCount && countButton(headline === "missing" ? mainButton : missing.length > 0 ? outlineButton : quietAction)}
      </div>
    </StatusPanel>
  );
}
