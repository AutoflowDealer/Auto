"use client";
import { useMemo, useState } from "react";
import { useQueries, useQuery, type RequestForQueries } from "convex/react";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton } from "@/components/page-kit/styles";
import { BoardSkeleton, pressed } from "@/components/tasks/TaskBoard";
import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { QuoteRow, StepButton, type RowContext } from "./QuoteRow";
import { firstOf, headline, titleOf, type Board, type OpenQuote, type Scope } from "./quoteWords";
import type { Approvals } from "./UnfinishedSale";

const TURNS = ["US", "ACCOUNTANT", "CUSTOMER"] as const satisfies readonly OpenQuote["waitingOn"][];
const ROWS = 20;
/** Enough to show how many on one line. They shrink to fit, so none is hidden on a phone. */
const PICTURED = 10;

function Pictures({ rows }: { rows: Board["rows"] }) {
  const ours = rows.filter((row) => row.waitingOn === "US");
  const others = rows.filter((row) => row.waitingOn !== "US");
  return (
    <div
      aria-hidden
      className="mb-5 flex items-end gap-1 [--car-surface:var(--show-panel)] sm:gap-3"
    >
      {[...ours, ...others].slice(0, PICTURED).map((row) => (
        <span key={row.quoteId} className="min-w-0 max-w-16 flex-1 pb-1">
          <CarShape
            shape={carShapeFor({ make: "", model: row.vehicle ?? "" })}
            tone={row.waitingOn === "US" ? "sold" : "waiting"}
          />
        </span>
      ))}
    </div>
  );
}

function Group({ turn, rows, complete, context }: {
  turn: OpenQuote["waitingOn"];
  rows: readonly OpenQuote[];
  complete: boolean;
  context: RowContext;
}) {
  const { t } = context.wording;
  const [limit, setLimit] = useState(ROWS);
  return (
    <section aria-labelledby={`quotes-${turn}`}>
      <h3 id={`quotes-${turn}`} className="flex items-baseline gap-2.5 border-b pb-2 pt-6 text-[1.0625rem] font-extrabold">
        {t(`QuoTurn${turn}`)}{" "}
        {complete && <span className="text-[0.9375rem] font-medium text-muted-foreground">{rows.length}</span>}
      </h3>
      <ul>
        {rows.slice(0, limit).map((quote) => (
          <QuoteRow key={quote.quoteId} quote={quote} context={context} />
        ))}
      </ul>
      {rows.length > limit && (
        <button type="button" onClick={() => setLimit(limit + ROWS)} className={cn(outlineButton, "mt-3")}>
          {t("QuoMore")}
        </button>
      )}
    </section>
  );
}

/** Whether what the manager was asked is known, and none of it was approved and waits for this person. */
function useNothingApproved({ orgId, access }: Pick<RowContext, "orgId" | "access">) {
  const queries = useMemo(
    (): RequestForQueries => (access.vehicles ? { asked: { query: api.approvals.listMyPendingApprovals, args: { orgId } } } : {}),
    [orgId, access.vehicles],
  );
  const asked: Approvals | Error | undefined = useQueries(queries).asked;
  return Array.isArray(asked) && asked.every((one) => one.status !== "APPROVED");
}

/** What is open, whose turn each one is, and the one to start with. */
export function QuotesBoard({ scope, unfinished, context, priceIn }: Readonly<{
  scope: Scope;
  /** A sale this person started and did not finish: undefined while it is not known. */
  unfinished: boolean | undefined;
  context: Omit<RowContext, "price">;
  priceIn: (currency: string) => RowContext["price"];
}>) {
  const { wording, access, orgId } = context;
  const { t } = wording;
  const board = useQuery(api.quoteBoard.open, { orgId, ...(scope === "mine" && { mine: true }) });
  const nothingApproved = useNothingApproved(context);
  const [turn, setTurn] = useState<OpenQuote["waitingOn"] | "ALL">("ALL");
  if (!board) return <BoardSkeleton label={t("QuoLoading")} />;

  const { rows, complete } = board;
  const row: RowContext = { ...context, price: priceIn(board.currency) };
  const said = headline(wording, scope, board, unfinished === false && nothingApproved);
  const first = firstOf(rows, access);
  const groups = TURNS.map((one) => ({ one, rows: rows.filter((quote) => quote.waitingOn === one) })).filter(
    (group) => turn === "ALL" || group.one === turn,
  );
  const empty = groups.every((group) => group.rows.length === 0);

  return (
    <div className="space-y-2">
      <StatusPanel id="quotes-status" turn={said.turn} calm={said.calm} sentence={said.sentence}>
        {rows.length > 0 && <Pictures rows={rows} />}
        {said.note && <p className="max-w-[62ch]">{said.note}</p>}
        {first && (
          <div className={cn("flex flex-wrap items-center justify-between gap-x-5 gap-y-3", said.note && "mt-4")}>
            <p className="min-w-0 flex-[1_1_240px] [overflow-wrap:anywhere]">
              {t("QuoStartHere")}:{" "}
              <b>
                <bdi>{titleOf(first, t)}</bdi>
                {first.vehicle && first.customerName && (
                  <>
                    {" · "}
                    <bdi>{first.customerName}</bdi>
                  </>
                )}
              </b>
              <span className="block">{t(`QuoStep${first.step}`)}</span>
            </p>
            <StepButton quote={first} context={row} main />
          </div>
        )}
      </StatusPanel>
      {rows.length > 0 && (
        <section aria-labelledby="quotes-open" className="pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="quotes-open" className="text-xl font-extrabold">
              {t("QuoList")}
            </h2>
            <div role="group" aria-label={t("QuoShow")} className="flex flex-wrap gap-2">
              {(["ALL", ...TURNS] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  aria-pressed={turn === one}
                  onClick={() => setTurn(one)}
                  className={cn(outlineButton, pressed, "px-4")}
                >
                  {t(one === "ALL" ? "QuoAll" : `QuoTurn${one}`)}
                </button>
              ))}
            </div>
          </div>
          {groups.map((group) =>
            group.rows.length > 0 ? (
              <Group key={group.one} turn={group.one} rows={group.rows} complete={complete} context={row} />
            ) : null,
          )}
          {empty && <p className="pt-6 text-muted-foreground">{t(complete ? "QuoNoneHere" : "QuoNoneHereRead")}</p>}
        </section>
      )}
    </div>
  );
}
