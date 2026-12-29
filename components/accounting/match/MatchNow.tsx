/** The top of the page: how many lines are left, whose turn it is, and the next step. */
import type { ReactNode } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { Said } from "../page/said";
import type { MatchView } from "./matchView";

type Ready = Extract<MatchView, { state: "ready" }>;
type Words = Readonly<{ sentence: string; bank?: string; turn?: string; calm?: boolean; note?: string }>;

function readyWords({ left, skipped, bank }: Ready, said: Said, works: boolean): Words {
  if (left.length > 0)
    // The count is said here, and the bank's own name goes in where the sentence is drawn.
    return { sentence: counted(said, "MatchLeft", left.length, { bank: "{bank}" }), bank: bank.name, turn: works ? "MatchYourTurn" : "MatchTheirTurn" };
  return { sentence: said.t(skipped.length > 0 ? "MatchAllSettled" : "MatchAllDone"), bank: bank.name, turn: "MatchCalm", calm: true };
}

function wordsOf(view: MatchView, said: Said, works: boolean): Words {
  const { t } = said;
  switch (view.state) {
    case "loading":
      return { sentence: t("MatchReading") };
    case "failed":
      return { sentence: t("MatchUnread") };
    case "noBank":
      return works ? { sentence: t("MatchNoBank"), turn: "MatchYourTurn" } : { sentence: t("MatchNoBankView"), note: "MatchNoBankNote" };
    case "empty":
      return works
        ? { sentence: t("MatchEmpty"), bank: view.bank.name, turn: "MatchYourTurn", note: "MatchEmptyNote" }
        : { sentence: t("MatchEmpty"), bank: view.bank.name, note: "MatchEmptyView" };
    case "ready":
      return readyWords(view, said, works);
  }
}

/** How much of the statement is matched, as a line and in words. */
function Progress({ view: { matched, all }, said: { t } }: Readonly<{ view: Ready; said: Said }>) {
  return (
    <div className="space-y-2">
      <p className="font-bold">{interpolate(t("MatchProgress"), { done: matched.length, all })}</p>
      <div aria-hidden className="h-3.5 overflow-hidden rounded-[5px] bg-(--show-page)">
        <div className="h-full bg-[#2c664c] dark:bg-[#93d3b2]" style={{ width: `${(matched.length / all) * 100}%` }} />
      </div>
    </div>
  );
}

export function MatchNow({ view, said, works, onRetry, children }: Readonly<{
  view: MatchView;
  said: Said;
  /** This person matches the lines. */
  works: boolean;
  onRetry: () => void;
  /** The next step, for someone who may take it. */
  children?: ReactNode;
}>) {
  const { t } = said;
  const { sentence, bank, turn, calm, note } = wordsOf(view, said, works);
  return (
    <StatusPanel id="match-status" turn={turn && t(turn)} calm={calm} sentence={sentence} values={bank === undefined ? undefined : { bank }}>
      <div role="status" className="empty:hidden">
        {view.state === "loading" && (
          <div aria-hidden className="space-y-4">
            <div className={cn(skeletonBar, "h-4 w-4/5")} />
            <div className={cn(skeletonBar, "h-4 w-3/5")} />
          </div>
        )}
      </div>
      {note && <p className="text-muted-foreground">{t(note)}</p>}
      {view.state === "ready" && <Progress view={view} said={said} />}
      <div className="mt-6 flex flex-wrap gap-2.5 empty:hidden">
        {children}
        {view.state === "failed" && (
          <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
        )}
      </div>
    </StatusPanel>
  );
}
