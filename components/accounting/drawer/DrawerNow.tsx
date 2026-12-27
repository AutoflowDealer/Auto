/** The top of the page: which step the box is at, what is needed now and from whom, and the figures behind it. */
import type { ReactNode } from "react";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { MinorAmount } from "../page/MoneyLine";
import { minorMoney, type Minor } from "../page/minorMoney";
import { dayText, type Said } from "../page/said";
import type { Read } from "../front/useAccountingReads";
import { counted, dayOf, hour, inAndOut, type Step } from "./drawerView";
import type { Movement, Session } from "./useDrawerReads";
import { interpolate } from "@/lib/i18n/interpolate";

const STEPS: readonly Step[] = ["open", "count", "approve"];
const STEP_WORDS: Readonly<Record<Step, string>> = { open: "BoxStepOpen", count: "BoxStepCount", approve: "BoxStepApprove" };

/** The day's three steps. `now` is null once all of them are done. */
export function StepBar({ now, said: { t } }: Readonly<{ now: Step | null; said: Said }>) {
  const at = now === null ? STEPS.length : STEPS.indexOf(now);
  return (
    <ol aria-label={t("BoxSteps")} className="grid grid-cols-3 gap-2 [overflow-wrap:anywhere]">
      {STEPS.map((step, index) => (
        <li
          key={step}
          aria-current={index === at ? "step" : undefined}
          className={cn(
            "border-t-[5px] pt-2.5 leading-snug",
            index < at && "border-foreground",
            index === at && "border-(--show-accent) text-(--show-accent-text)",
            index > at && "border-(--show-past) text-muted-foreground",
          )}
        >
          <span className={cn("block", index === at && "font-extrabold")}>{t(STEP_WORDS[step])}</span>
          <span className="block text-[0.9375rem]">{t(index < at ? "BoxStepDone" : index === at ? "BoxStepNow" : "BoxStepLater")}</span>
        </li>
      ))}
    </ol>
  );
}

export type Top =
  | { state: "loading" }
  | { state: "failed" }
  | Readonly<{
      state: "ready";
      /** The box this page follows, or the one finished today. */
      session: Session | null;
      /** Everything is done for today. */
      finished: boolean;
      manages: boolean;
      /** This person can approve this box. */
      approves: boolean;
      /** This person counted it. */
      countedIt: boolean;
    }>;

type Words = Readonly<{ sentence: string; turn?: string; calm?: boolean; note?: string; amount?: Minor }>;

function wordsOf(top: Top): Words {
  if (top.state === "loading") return { sentence: "BoxReading" };
  if (top.state === "failed") return { sentence: "BoxUnread", note: "BoxUnreadNote" };
  const { session, finished, manages, approves, countedIt } = top;
  if (!session)
    return manages ? { turn: "BoxYourTurn", sentence: "BoxOpenIt", note: "BoxOpenItNote" } : { sentence: "BoxNotOpen" };
  if (session.status === "OPEN")
    return manages ? { turn: "BoxYourTurn", sentence: "BoxCountIt", note: "BoxCountItNote" } : { sentence: "BoxNotCounted" };
  if (session.status === "COUNTING")
    return manages ? { turn: "BoxYourTurn", sentence: "BoxWriteIt", note: "BoxWriteItNote" } : { sentence: "BoxBeingCounted" };
  const figures = counted(session);
  const gap = figures?.gap ?? "none";
  if (finished) {
    const sentence = { none: "BoxDoneRight", short: "BoxDoneShort", over: "BoxDoneOver" }[gap];
    return { turn: "BoxDone", calm: true, sentence, amount: figures?.by };
  }
  const sentence = { none: "BoxRight", short: "BoxShort", over: "BoxOver" }[gap];
  if (approves) return { turn: "BoxDecide", sentence, amount: figures?.by };
  return { turn: "BoxWaiting", sentence, amount: figures?.by, note: countedIt ? "BoxWaitingYou" : "BoxWaitingNote" };
}

export function DrawerNow({ top, said, onRetry, children }: Readonly<{ top: Top; said: Said; onRetry: () => void; children: ReactNode }>) {
  const { t } = said;
  const { sentence, turn, calm, note, amount } = wordsOf(top);
  const session = top.state === "ready" ? top.session : null;
  // A box from another day is never taken for today's.
  const day = session && dayText(said, dayOf(said, session.closedAt ?? session.openedAt));
  return (
    <StatusPanel
      id="drawer-status"
      turn={turn && t(turn)}
      calm={calm}
      sentence={t(sentence)}
      values={amount ? { amount: minorMoney(said, amount) } : undefined}
    >
      <div role="status" className="empty:hidden">
        {top.state === "loading" && (
          <div aria-hidden className="space-y-4">
            <div className={cn(skeletonBar, "h-4 w-4/5")} />
            <div className={cn(skeletonBar, "h-4 w-3/5")} />
          </div>
        )}
      </div>
      {note && <p>{t(note)}</p>}
      {day && <p className="text-muted-foreground">{interpolate(t(session.closedAt === undefined ? "BoxOpenedOn" : "BoxCountedOn"), { day })}</p>}
      <div className="mt-6 flex flex-wrap gap-2.5 empty:hidden">
        {children}
        {top.state === "failed" && (
          <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
        )}
      </div>
    </StatusPanel>
  );
}

function Figure({ name, small, children }: Readonly<{ name: string; small?: string; children: ReactNode }>) {
  return (
    <div className="border-t px-5 py-4 first:border-t-0 @min-[640px]:border-s @min-[640px]:border-t-0 @min-[640px]:first:border-s-0">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="text-[1.375rem] font-extrabold leading-snug">{children}</dd>
      {small && <dd className="text-[0.9375rem] text-muted-foreground">{small}</dd>}
    </div>
  );
}

/** Before the count: what the box opened with, and what went in and out. After it: the server's expected, counted and difference. */
export function Figures({ session, moves, said }: Readonly<{ session: Session; moves: Read<readonly Movement[]>; said: Said }>) {
  const { t } = said;
  const own = (minor: number): Minor => ({ minor, currency: session.currency });
  const figures = counted(session);
  const flow = moves.state === "ready" ? inAndOut(moves.data) : null;
  const flowAmount = (minor: number | undefined) => {
    if (minor !== undefined) return <MinorAmount amount={own(minor)} said={said} />;
    return <span className="text-base font-semibold text-muted-foreground">{t(moves.state === "failed" ? "CashPageUnsure" : "BoxMovesReading")}</span>;
  };
  return (
    <dl aria-label={t("BoxFigures")} className="grid rounded-[22px] border [overflow-wrap:anywhere] @min-[640px]:grid-cols-3">
      {figures ? (
        <>
          <Figure name={t("BoxExpected")}><MinorAmount amount={figures.expected} said={said} /></Figure>
          <Figure name={t("BoxCounted")}><MinorAmount amount={figures.counted} said={said} /></Figure>
          {figures.gap === "none" ? (
            <Figure name={t("BoxNoGap")}>{t("BoxNoGapValue")}</Figure>
          ) : (
            <Figure name={t(figures.gap === "short" ? "BoxShortBy" : "BoxOverBy")}><MinorAmount amount={figures.by} said={said} /></Figure>
          )}
        </>
      ) : (
        <>
          <Figure name={t("BoxOpenedWith")} small={interpolate(t("BoxAt"), { time: hour(said, session.openedAt) })}>
            <MinorAmount amount={own(session.openingFloatMinor)} said={said} />
          </Figure>
          <Figure name={t("BoxCameIn")}>{flowAmount(flow?.came)}</Figure>
          <Figure name={t("BoxWentOut")}>{flowAmount(flow?.went)}</Figure>
        </>
      )}
    </dl>
  );
}
