/** What went in and out of the box, the other boxes not finished, and the earlier counts. */
import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { Fact, facts, MinorAmount, MoneyLine } from "../page/MoneyLine";
import { minorMoney } from "../page/minorMoney";
import { dayText, type Said } from "../page/said";
import { counted, dayOf, gapText, goesIn, inAndOut, moment, MOST_LISTED, MOVE_WORDS, STATE_WORDS } from "./drawerView";
import type { Movement, Session } from "./useDrawerReads";

function MoveLines({ moves, currency, said }: Readonly<{ moves: readonly Movement[]; currency: string; said: Said }>) {
  const { t } = said;
  const inOrder = moves.toSorted((one, other) => one.occurredAt - other.occurredAt);
  return (
    <ul className="border-t">
      {inOrder.map((move) => {
        const came = goesIn(move);
        const when = moment(said, move.occurredAt);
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

type OfBox = Readonly<{ orgId: Id<"organizations">; session: Session; said: Said }>;

function ReadMoves({ orgId, session: { _id, currency }, said }: OfBox) {
  const { t } = said;
  const moves = useQuery(api.cashDrawer.listMovements, { orgId, sessionId: _id });
  if (moves === undefined) return <p role="status" className="text-muted-foreground">{t("BoxMovesReading")}</p>;
  if (moves.length === 0) return <p className="text-muted-foreground">{t("BoxMovesNone")}</p>;
  const { came, went } = inAndOut(moves);
  return (
    <>
      <dl className={facts}>
        <Fact name={t("BoxCameIn")}><MinorAmount amount={{ minor: came, currency }} said={said} /></Fact>
        <Fact name={t("BoxWentOut")}><MinorAmount amount={{ minor: went, currency }} said={said} /></Fact>
      </dl>
      <MoveLines moves={moves} currency={currency} said={said} />
    </>
  );
}

/** What went in and out of one box. The server sends all of it at once, so it is drawn only in a row that someone opened. */
const RowMoves = (box: OfBox) => (
  <LoadBoundary failed={box.said.t("BoxMovesUnread")}>
    <ReadMoves {...box} />
  </LoadBoundary>
);

/** The movements of the box this page follows. */
export const Moves = (box: OfBox) => (
  <ClosedRows>
    <ClosedRow title={box.said.t("BoxSeeMoves")}>
      <RowMoves {...box} />
    </ClosedRow>
  </ClosedRows>
);

const TONES = { OPEN: "quiet", COUNTING: "quiet", CLOSED: "waiting", APPROVED: "done" } as const;

/** One box on a line: its day, how it stands, and what was counted. */
function SessionRow({ orgId, session, said, children }: OfBox & Readonly<{ children?: ReactNode }>) {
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
        <Fact name={t("BoxOpenedAt")}>{moment(said, openedAt)}</Fact>
        {figures && <Fact name={t("BoxExpected")}><MinorAmount amount={figures.expected} said={said} /></Fact>}
        {figures && <Fact name={t("BoxNoGap")}>{gap}</Fact>}
      </dl>
      <section className="space-y-4">
        <h3 className="font-extrabold">{t("BoxSeeMoves")}</h3>
        <RowMoves orgId={orgId} session={session} said={said} />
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

export function EarlierCounts({ orgId, whole, sessions, said }: Readonly<{
  orgId: Id<"organizations">;
  /** Every box was sent. When not, nothing is said about the ones that were left out. */
  whole: boolean;
  /** The approved ones. */
  sessions: readonly Session[];
  said: Said;
}>) {
  const { t } = said;
  return (
    <section aria-labelledby="drawer-earlier" className="space-y-3">
      <h2 id="drawer-earlier" className="text-xl font-extrabold">{t("BoxEarlier")}</h2>
      {sessions.length === 0 ? (
        whole && <p className="text-muted-foreground">{t("BoxEarlierNone")}</p>
      ) : (
        <ClosedRows>
          {sessions.map((session) => <SessionRow key={session._id} orgId={orgId} session={session} said={said} />)}
        </ClosedRows>
      )}
      {!whole && <p className="text-[0.9375rem] text-muted-foreground">{interpolate(t("BoxEarlierLast"), { n: MOST_LISTED })}</p>}
    </section>
  );
}
