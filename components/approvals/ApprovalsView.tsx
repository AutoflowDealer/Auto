"use client";
import { useCallback, useState, type ComponentProps } from "react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { CalmLine, StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { useCurrency } from "@/hooks/useCurrency";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { interpolate } from "@/lib/i18n/interpolate";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { cn } from "@/lib/utils";
import {
  isListed,
  keyOf,
  sortRequests,
  type Can,
  type Decision,
  type Kind,
  type ListedKind,
  type OrgId,
  type Read,
  type Request,
  type Waiting,
} from "./approvalItems";
import { DecidedRequests } from "./DecidedRequests";
import { DecisionDialog, type Live } from "./DecisionDialog";
import { MoreRequests } from "./MoreRequests";
import { AskedBy, RequestBody, RequestRow, type Page } from "./RequestParts";
import { kindsNamed, wordsOf, type Say } from "./requestWords";
import { useWaiting } from "./useApprovalReads";
import { useDecisions, type Decisions } from "./useDecisions";

function Loading({ label }: { label: string }) {
  return (
    <div role="status" data-testid="approvals-loading" className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
      <span className="sr-only">{label}</span>
      {["w-1/3", "w-4/5", "w-1/2", "w-2/3"].map((width) => (
        <span key={width} aria-hidden className={cn(skeletonBar, "block h-5", width)} />
      ))}
    </div>
  );
}

/** What could not be read, and what the server cut. While either is there, no count here is final. */
function Missing({ say, unread, capped }: { say: Say; unread: readonly Kind[]; capped: readonly Kind[] }) {
  if (unread.length + capped.length === 0) return null;
  return (
    <div role="status" data-testid="approvals-partial" className="space-y-1 font-bold text-(--show-amber-text)">
      {unread.length > 0 && <p>{interpolate(say.t("ApvUnread"), { kinds: kindsNamed(say, unread) })}</p>}
      {capped.length > 0 && <p>{interpolate(say.t("ApvCut"), { kinds: kindsNamed(say, capped) })}</p>}
    </div>
  );
}

function Requests({ page, waiting, decisions, onRows }: Readonly<{
  page: Page;
  waiting: Waiting;
  decisions: Decisions;
  onRows: ComponentProps<typeof MoreRequests>["onRows"];
}>) {
  const { say } = page;
  const { t } = say;
  const { cappedKinds, unreadKinds } = waiting;
  const known = new Set([...waiting.items.map(keyOf), ...decisions.hidden]);
  const { mine } = sortRequests(waiting.items, decisions.hidden);
  const whole = cappedKinds.length + unreadKinds.length === 0;
  const [first, ...next] = mine;
  const turn = !whole ? "ApvTurnAtLeast" : mine.length === 1 ? "ApvTurnOne" : "ApvTurn";
  return (
    <>
      <Missing say={say} unread={unreadKinds} capped={cappedKinds} />
      {first ? (
        <StatusPanel
          id="approval-first"
          turn={interpolate(t(turn), { n: mine.length })}
          sentence={wordsOf(say, first).question.text}
          values={wordsOf(say, first).question.values}
        >
          <p className="mb-4 text-muted-foreground">
            <AskedBy page={page} item={first} />
          </p>
          <RequestBody key={keyOf(first)} page={page} item={first} main />
        </StatusPanel>
      ) : whole ? (
        <CalmLine>{t("ApvClear")}</CalmLine>
      ) : (
        <p className="font-bold">{t("ApvNoneRead")}</p>
      )}
      {next.length > 0 && (
        <section aria-labelledby="approval-next">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id="approval-next" className="text-xl font-extrabold">
              {t("ApvNext")}
            </h2>
            <span className="text-muted-foreground">{t("ApvOldestFirst")}</span>
          </div>
          <ul className="border-t">
            {next.map((item) => (
              <RequestRow key={keyOf(item)} page={page} item={item} />
            ))}
          </ul>
        </section>
      )}
      {cappedKinds.filter(isListed).map((kind) => (
        <MoreRequests key={kind} kind={kind} page={page} known={known} onRows={onRows} />
      ))}
    </>
  );
}

/** The requests that wait for another person. */
function Others({ page, items }: Readonly<{ page: Page; items: readonly Request[] }>) {
  const { say } = page;
  if (items.length === 0) return null;
  return (
    <ClosedRow title={say.t("ApvOthers")} summary={counted(say, "ApvOthersCount", items.length)}>
      <p className="text-muted-foreground">{say.t("ApvOthersNote")}</p>
      <ul className="border-t">
        {items.map((item) => (
          <RequestRow key={keyOf(item)} page={page} item={item} />
        ))}
      </ul>
    </ClosedRow>
  );
}

/** A request that a cut or unread list does not name may still wait, so only a whole answer says that it left. */
function liveOf(opened: Request, waiting: Read<Waiting>, later: readonly Request[]): Live {
  if (waiting.state !== "ready") return { why: "unseen" };
  const { items, cappedKinds, unreadKinds } = waiting.data;
  const item = [...items, ...later].find((other) => keyOf(other) === keyOf(opened));
  if (item) return { item };
  return { why: [...cappedKinds, ...unreadKinds].includes(opened.kind) ? "unseen" : "gone" };
}

/**
 * What waits for this person's decision: the oldest in full, the rest under it. The dialog and its
 * retry keys live here, above everything that a new answer from the server may replace.
 */
export function ApprovalsView({ orgId, can, moneyOnly }: Readonly<{
  orgId: OrgId;
  can: Can;
  /** This person confirms arrived money and decides nothing else. */
  moneyOnly: boolean;
}>) {
  const { t, locale } = useLanguage();
  const { code } = useCurrency();
  const settings = useOrgSettings();
  const now = useNow();
  const waiting = useWaiting(orgId);
  const decisions = useDecisions(orgId, t);
  const [deciding, setDeciding] = useState<{ item: Request; status: Decision } | null>(null);
  const [later, setLater] = useState<Partial<Record<ListedKind, readonly Request[]>>>({});
  const onRows = useCallback(
    (kind: ListedKind, rows: readonly Request[]) => setLater((all) => ({ ...all, [kind]: rows })),
    [],
  );
  const page: Page = {
    orgId,
    say: {
      t,
      locale,
      currency: code,
      ownCurrency: settings === undefined ? undefined : code,
      timeZone: resolveOrgTimeZone(settings?.timezone),
    },
    now,
    can,
    onDecide: (item, status) => setDeciding({ item, status }),
    lost: (item) => {
      const sent = decisions.sentFor(item);
      return sent?.unknown ? sent.status : undefined;
    },
  };
  const close = () => setDeciding(null);
  return (
    <PageFrame>
      <PageHead title={t("ApvTitle")} note={t(moneyOnly ? "ApvNoteMoney" : "ApvNote")} />
      <div className="mt-5 space-y-7">
        {waiting.state === "loading" && <Loading label={t("ApvLoading")} />}
        {waiting.state === "failed" && (
          <div role="alert" className={cn(panel, "px-[18px] py-[22px]")}>
            <p className="font-bold">{t("ApvFailed")}</p>
            <button type="button" onClick={waiting.retry} className={cn(outlineButton, "mt-3")}>
              {t("WorkRetry")}
            </button>
          </div>
        )}
        {waiting.state === "ready" && <Requests page={page} waiting={waiting.data} decisions={decisions} onRows={onRows} />}
        <ClosedRows>
          {waiting.state === "ready" && <Others page={page} items={sortRequests(waiting.data.items, decisions.hidden).others} />}
          <DecidedRequests page={page} receipts={decisions.receipts} />
        </ClosedRows>
      </div>
      {deciding && (
        <MoneySurfaceErrorBoundary
          key={`${keyOf(deciding.item)}:${deciding.status}`}
          fallback={<WorkDialog title={t("ApvTitle")} note={t("ApvFailedPart")} onClose={close} />}
        >
          <DecisionDialog
            page={page}
            opened={deciding.item}
            live={liveOf(deciding.item, waiting, Object.values(later).flat())}
            status={deciding.status}
            decisions={decisions}
            onClose={close}
          />
        </MoneySurfaceErrorBoundary>
      )}
    </PageFrame>
  );
}
