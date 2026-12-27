import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { withValues } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { When } from "@/components/page-kit/When";
import { applicationDealHref } from "@/components/sales/wizard/steps/OpenCashDealAction";
import { cn } from "@/lib/utils";
import { canRefuse, elsewhereOf, type Can, type Decision, type OrgId, type Read, type Request } from "./approvalItems";
import { changesOf, factsOf, wordsOf, type RequestWords, type Said, type Say, type Told } from "./requestWords";
import { useRest, type Rest } from "./useApprovalReads";

/** What the parts of the page share. */
export type Page = Readonly<{
  orgId: OrgId;
  say: Say;
  now: number;
  can: Can;
  onDecide: (item: Request, status: Decision) => void;
  /** The answer already sent to a request, while nobody knows whether it was saved: no other may be given. */
  lost: (item: Request) => Decision | undefined;
}>;
type Shown = Readonly<{ page: Page; item: Request }>;

const textLink =
  "inline-flex min-h-11 items-center font-bold text-(--show-accent-text) underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)";

/** A sentence with its values apart from its direction, without the accent colour. */
export const SaidText = ({ said }: { said: Said }) => <>{withValues(said.text.replace(/[[\]]/g, ""), said.values)}</>;

const Asked = ({ page: { say, now }, item }: Shown) => (
  <>
    <bdi>{item.askedByName?.trim() || say.t("ApvNobody")}</bdi>
    {" · "}
    <When at={item.askedAt} now={now} />
  </>
);
/** Who asked, and when; nothing for a request from a list that does not say it. */
export const AskedBy = (shown: Shown) => (shown.item.askedAt > 0 ? <Asked {...shown} /> : null);

function FactList({ facts }: { facts: readonly (readonly [string, string])[] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="divide-y">
      {facts.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-6 py-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 font-bold [overflow-wrap:anywhere]">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Everything known about one request: why it was asked, and its figures. */
export function RequestFacts({ page, item, rest }: Readonly<{ page: Page; item: Told; rest: Read<Rest> }>) {
  const { say } = page;
  const { t } = say;
  const known = rest.state === "ready" ? rest.data : {};
  const changes = known.edit ? changesOf(say, known.edit, item) : null;
  const reason = item.kind === "VEHICLE_EDIT" ? undefined : item.reason?.trim();
  return (
    <div className="space-y-3">
      {reason && (
        <p className="whitespace-pre-wrap">
          {/* Beside an answer and its note, these words need a name of their own. */}
          {"outcome" in item && (
            <span className="text-muted-foreground">{t(item.kind === "CASH_DRAWER" ? "ApvPastCountNote" : "ApvPastReason")} </span>
          )}
          <bdi>{reason}</bdi>
        </p>
      )}
      <FactList facts={factsOf(say, item, known)} />
      {changes && known.edit?.vehicle && <p className="font-bold">{t(changes.length > 0 ? "ApvChanges" : "ApvChangeNone")}</p>}
      {changes && <FactList facts={changes} />}
      {known.refund?.sourceChequeLabel && known.refund.originatingSaleStatus === "CANCELLED" && <p>{t("ApvSaleCancelled")}</p>}
      {item.withheld && <p className="text-muted-foreground">{t("ApvWithheld")}</p>}
      {rest.state === "loading" && (
        <p role="status">
          <span className="sr-only">{t("ApvReading")}</span>
          <span aria-hidden className={cn(skeletonBar, "block h-4 w-2/3")} />
        </p>
      )}
      {rest.state === "failed" && (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="font-bold text-(--show-amber-text)">{t("ApvRestFailed")}</span>
          <button type="button" onClick={rest.retry} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        </div>
      )}
    </div>
  );
}

function Half({ title, tone, children }: { title: string; tone: "yes" | "no" | "off"; children: ReactNode }) {
  return (
    <div className="min-w-0 border-t py-3 @min-[640px]:px-5 @min-[640px]:first:ps-0 @min-[640px]:[&+&]:border-s">
      <p
        className={cn(
          "font-extrabold",
          tone === "yes" && "text-[#2c664c] dark:text-[#93d3b2]",
          tone === "off" && "text-(--show-amber-text)",
        )}
      >
        {title}
      </p>
      <p className="mt-0.5">{children}</p>
    </div>
  );
}

/** What each answer does, said before it is given. */
function Halves({ words }: { words: RequestWords }) {
  return (
    <div className="grid @min-[640px]:grid-cols-2">
      {words.off ? (
        <Half title={words.off.short} tone="off">
          {words.off.why}
        </Half>
      ) : (
        <Half title={words.yesTitle} tone="yes">
          {words.yes}
        </Half>
      )}
      <Half title={words.noTitle} tone="no">
        {words.no}
      </Half>
    </div>
  );
}

/** The one page that shows more of it, among those this person may open. */
function Source({ page: { orgId, say, can }, item }: Shown) {
  const { applicationId, vehicleId, customerId, kind } = item;
  const { t } = say;
  if (applicationId && can.deals)
    return (
      <Link href={applicationDealHref(orgId, applicationId)} className={textLink}>
        {t(kind === "NO_COSTS" ? "ApvCostLink" : "ApvOpenDeal")}
      </Link>
    );
  if (vehicleId && can.cars)
    return (
      <Link href={`/${orgId}/vehicles?highlightId=${vehicleId}`} className={textLink}>
        {t("ApvOpenCar")}
      </Link>
    );
  if (customerId && can.customers)
    return (
      <Link href={`/${orgId}/customers/${customerId}`} className={textLink}>
        {t("ApvOpenCustomer")}
      </Link>
    );
  return null;
}

/** The answers this person may give. */
function Actions({ page, item, words, main }: Shown & { words: RequestWords; main: boolean }) {
  const { say, onDecide } = page;
  const strong = main ? mainButton : outlineButton;
  const lost = page.lost(item);
  if (lost)
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <button type="button" onClick={() => onDecide(item, lost)} className={cn(strong, "@max-[480px]:w-full")}>
          {say.t("ApvCheckAnswer")}
        </button>
        <Source page={page} item={item} />
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      {!item.waitsForOther && !words.off && (
        <button type="button" onClick={() => onDecide(item, "APPROVED")} className={cn(strong, "@max-[480px]:w-full")}>
          {words.ok}
        </button>
      )}
      {!item.waitsForOther && canRefuse(item.kind) && (
        <button type="button" onClick={() => onDecide(item, "REJECTED")} className={cn(outlineButton, "@max-[480px]:flex-1")}>
          {words.refuse}
        </button>
      )}
      <Source page={page} item={item} />
    </div>
  );
}

/** One whole request. It reads what the list leaves out only while it is in front of someone. */
export function RequestBody({ page, item, main = false }: Shown & { main?: boolean }) {
  const { orgId, say, can } = page;
  const { t } = say;
  const rest = useRest(orgId, item);
  const words = wordsOf(say, item, rest);
  const elsewhere = elsewhereOf(item.kind);
  return (
    <div className="space-y-4">
      <RequestFacts page={page} item={item} rest={rest} />
      {elsewhere ? (
        <>
          {words.off && <p className="font-bold text-(--show-amber-text)">{words.off.why}</p>}
          <p>{t(`ApvWhere_${item.kind}`)}</p>
          {can[elsewhere.opens] ? (
            <Link href={`/${orgId}/${elsewhere.path}`} className={main ? mainButton : outlineButton}>
              {t(`ApvGo_${elsewhere.page}`)}
            </Link>
          ) : (
            <p>{t(`ApvNoDoor_${elsewhere.page}`)}</p>
          )}
        </>
      ) : (
        <>
          {page.lost(item) ? (
            <p className="font-bold text-(--show-amber-text)">{t("ApvLost")}</p>
          ) : (
            !item.waitsForOther && <Halves words={words} />
          )}
          <Actions page={page} item={item} words={words} main={main} />
        </>
      )}
    </div>
  );
}

/** A request further down the list: what is asked, by whom, and the rest once opened. */
export function RequestRow({ page, item }: Shown) {
  const words = wordsOf(page.say, item);
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b">
      <details
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
        data-testid={`approval-row-${item.kind}`}
        className="group/request"
      >
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg px-1 py-3 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) [&::-webkit-details-marker]:hidden">
          <span className="grid min-w-0 flex-1 gap-x-6 [overflow-wrap:anywhere] @min-[640px]:grid-cols-[minmax(0,1fr)_13rem] @min-[640px]:items-center">
            <span className="min-w-0">
              <span className="block text-[1.0625rem] font-extrabold">
                <SaidText said={words.question} />
              </span>
              <span className="block text-muted-foreground">
                <AskedBy page={page} item={item} />
              </span>
            </span>
            <span className="text-muted-foreground">
              {words.kind}
              {words.off && <span className="block font-bold text-(--show-amber-text)">{words.off.short}</span>}
            </span>
          </span>
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground transition-transform group-open/request:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        {open && (
          <div className="px-1 pb-6 pt-1">
            <RequestBody page={page} item={item} />
          </div>
        )}
      </details>
    </li>
  );
}
