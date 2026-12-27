/** What went in and out of the box, the other boxes not finished, and the days before. */
import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Read } from "../front/useAccountingReads";
import { Fact, facts, MinorAmount, MoneyLine } from "../page/MoneyLine";
import { minorMoney } from "../page/minorMoney";
import { dayText, type Said } from "../page/said";
import { counted, dayOf, gapText, goesIn, hour, MOVE_WORDS, STATE_WORDS } from "./drawerView";
import type { Movement, Session } from "./useDrawerReads";

/** The server sends the latest boxes only, up to this many. */
const MOST_LISTED = 200;

function MoveLines({ moves, currency, said }: Readonly<{ moves: readonly Movement[]; currency: string; said: Said }>) {
  const { t } = said;
  if (moves.length === 0) return <p className="text-muted-foreground">{t("BoxMovesNone")}</p>;
  const inOrder = moves.toSorted((one, other) => one.occurredAt - other.occurredAt);
  return (
    <ul className="border-t">
      {inOrder.map((move) => {
        const came = goesIn(move);
        const when = interpolate(t("BoxWhen"), { day: dayText(said, dayOf(said, move.occurredAt)), time: hour(said, move.occurredAt) });
        // The words on a deposit are the server's own, for the books.
        const why = move.type === "BANK_DEPOSIT" ? undefined : move.notes;
        return (
          <li key={move._id} className="border-b px-1 py-3">
            <MoneyLine
              name={t(MOVE_WORDS[move.type])}
              small={<>{when}{why && <><span aria-hidden> · </span><bdi>{why}</bdi></>}</>}
              state={{ tone: came ? "done" : "quiet", words: t(came ? "BoxIn" : "BoxOut") }}
            >
              <MinorAmount amount={{ minor: move.amountMinor, currency }} said={said} />
            </MoneyLine>
          </li>
        );
      })}
    </ul>
  );
}

/** The movements of the box this page follows. */
export function Moves({ session, moves, said, onRetry }: Readonly<{
  session: Session;
  moves: Read<readonly Movement[]>;
  said: Said;
  onRetry: () => void;
}>) {
  const { t } = said;
  return (
    <section aria-labelledby="drawer-moves" className="space-y-3">
      <h2 id="drawer-moves" className="text-xl font-extrabold">{t("BoxMoves")}</h2>
      {moves.state === "failed" ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <p className="font-bold text-(--show-amber-text)">{t("BoxMovesUnread")}</p>
          <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
        </div>
      ) : moves.state === "ready" ? (
        <MoveLines moves={moves.data} currency={session.currency} said={said} />
      ) : (
        <p role="status" className="text-muted-foreground">{t("BoxMovesReading")}</p>
      )}
    </section>
  );
}

/** The movements of a box whose row was opened. They are asked for only then. */
function RowMoves({ orgId, session, said }: Readonly<{ orgId: Id<"organizations">; session: Session; said: Said }>) {
  const moves = useQuery(api.cashDrawer.listMovements, { orgId, sessionId: session._id });
  if (moves === undefined) return <p role="status" className="text-muted-foreground">{said.t("BoxMovesReading")}</p>;
  return <MoveLines moves={moves} currency={session.currency} said={said} />;
}

const TONES = { OPEN: "quiet", COUNTING: "quiet", CLOSED: "waiting", APPROVED: "done" } as const;

/** One box on a line: its day, how it stands, and what was counted. */
function SessionRow({ orgId, session, said, children }: Readonly<{ orgId: Id<"organizations">; session: Session; said: Said; children?: ReactNode }>) {
  const { t } = said;
  const { currency, openedAt, closedAt } = session;
  const figures = counted(session);
  const gap = figures && gapText(said, minorMoney(said, figures.by), figures.gap);
  return (
    <ClosedRow
      line={
        <MoneyLine
          name={dayText(said, dayOf(said, closedAt ?? openedAt))}
          small={session.branchId ? t("BoxBranch") : undefined}
          state={
            // On an approved box the difference is the news, and its approval is not.
            session.status === "APPROVED" && gap
              ? { tone: figures.gap === "none" ? "done" : "quiet", words: figures.gap === "none" ? t("BoxNoGapLong") : gap }
              : { tone: TONES[session.status], words: t(STATE_WORDS[session.status]) }
          }
        >
          <MinorAmount amount={figures?.counted ?? { minor: session.openingFloatMinor, currency }} said={said} />
        </MoneyLine>
      }
    >
      {children && <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 empty:hidden">{children}</div>}
      <dl className={facts}>
        <Fact name={t("BoxOpenedWith")}><MinorAmount amount={{ minor: session.openingFloatMinor, currency }} said={said} /></Fact>
        <Fact name={t("BoxOpenedAt")}>{interpolate(t("BoxWhen"), { day: dayText(said, dayOf(said, openedAt)), time: hour(said, openedAt) })}</Fact>
        {figures && <Fact name={t("BoxExpected")}><MinorAmount amount={figures.expected} said={said} /></Fact>}
        {figures && <Fact name={t("BoxNoGap")}>{gap}</Fact>}
      </dl>
      <section>
        <h3 className="mb-2 font-extrabold">{t("BoxSeeMoves")}</h3>
        <LoadBoundary failed={t("BoxMovesUnread")}>
          <RowMoves orgId={orgId} session={session} said={said} />
        </LoadBoundary>
      </section>
    </ClosedRow>
  );
}

export function OtherBoxes({ orgId, sessions, said, actions }: Readonly<{
  orgId: Id<"organizations">;
  sessions: readonly Session[];
  said: Said;
  /** The next step of each, for whoever may take it. */
  actions: (session: Session) => ReactNode;
}>) {
  if (sessions.length === 0) return null;
  return (
    <section aria-labelledby="drawer-others" className="space-y-3">
      <h2 id="drawer-others" className="text-xl font-extrabold">{said.t("BoxOthers")}</h2>
      <ClosedRows>
        {sessions.map((session) => (
          <SessionRow key={session._id} orgId={orgId} session={session} said={said}>{actions(session)}</SessionRow>
        ))}
      </ClosedRows>
    </section>
  );
}

export function EarlierDays({ orgId, all, sessions, said }: Readonly<{
  orgId: Id<"organizations">;
  /** How many boxes were sent. */
  all: number;
  /** The approved ones. */
  sessions: readonly Session[];
  said: Said;
}>) {
  const { t } = said;
  return (
    <section aria-labelledby="drawer-earlier" className="space-y-3">
      <h2 id="drawer-earlier" className="text-xl font-extrabold">{t("BoxEarlier")}</h2>
      {sessions.length === 0 ? (
        <p className="text-muted-foreground">{t("BoxEarlierNone")}</p>
      ) : (
        <ClosedRows>
          {sessions.map((session) => <SessionRow key={session._id} orgId={orgId} session={session} said={said} />)}
        </ClosedRows>
      )}
      {all >= MOST_LISTED && <p className="text-[0.9375rem] text-muted-foreground">{interpolate(t("BoxEarlierLast"), { n: MOST_LISTED })}</p>}
    </section>
  );
}
