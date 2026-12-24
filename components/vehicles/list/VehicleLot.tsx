"use client";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS as P } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { LotBones, RowBones } from "./LotBones";
import { CarDialogs, ListDialog } from "./LotDialogs";
import { LotRequests, waitingRequests } from "./LotRequests";
import { LotCard, LotRow } from "./LotRow";
import { LIST_ID, LotStatus } from "./LotStatus";
import { LotTools, PickedCars } from "./LotTools";
import { isHere } from "./lotView";
import { useLotChoice, type LotChoice } from "./useLotChoice";
import { useLotQueue, type LotDialog, type LotQueue, type OpenDialog } from "./useLotQueue";
import { useNow, type LotAccess, type LotPage } from "./useLotReads";

/** The ways to add a car, for whoever may use them. An import compares costs, so it also needs the right to see them. */
function AddCars({ q, main }: Readonly<{ q: LotQueue; main: boolean }>) {
  const { access, said } = q.page;
  const { t } = said;
  if (!access.create && !access.askCreate) return null;
  return (
    <div className="flex flex-wrap gap-2.5">
      <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "add" })} className={main ? mainButton : outlineButton}>
        {t(access.create ? "LotAdd" : "LotAskToAdd")}
      </button>
      {access.create && access.cost && (
        <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "import" })} className={outlineButton}>
          {t("LotFromExcel")}
        </button>
      )}
    </div>
  );
}

/** What the list could not be told, and a way to ask again. */
function Doubts({ q }: Readonly<{ q: LotQueue }>) {
  const { t } = q.page.said;
  // The panel over the list already says it for the cars here.
  const failed = q.shown.some((car) => !isHere(car) && q.factOf(car).state === "unknown");
  return (
    <>
      {failed && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="font-bold text-(--show-amber-text)">{t("LotFactsFailed")}</p>
          <button type="button" onClick={q.retryFacts} className={cn(outlineButton, "px-4")}>
            {t("WorkRetry")}
          </button>
        </div>
      )}
      {q.waitingUnsure && <p className="mt-4 font-bold text-(--show-amber-text)">{t("LotWaitingUnsure")}</p>}
    </>
  );
}

function CarList({ q }: Readonly<{ q: LotQueue }>) {
  const { t } = q.page.said;
  // Cars come newest first and the oldest go on top, so rows wait until none can push them down.
  if (!q.listed) return <RowBones />;
  if (q.shown.length === 0)
    // Older pages may still hold a match, so "none" is said only when they were read. A search says it over the list.
    return !q.narrowed && q.complete ? <p className="py-6 font-bold">{t("NoVehiclesFound")}</p> : null;
  return q.view === "cards" ? (
    <ul className="mt-4 grid gap-4 @min-[560px]:grid-cols-2 @min-[900px]:grid-cols-3">
      {q.shown.map((car) => (
        <LotCard key={car._id} car={car} q={q} />
      ))}
    </ul>
  ) : (
    <ul className="mt-3 border-t">
      {q.shown.map((car) => (
        <LotRow key={car._id} car={car} q={q} />
      ))}
    </ul>
  );
}

function Lot({ page, choice, open }: Readonly<{ page: LotPage; choice: LotChoice; open: OpenDialog }>) {
  const q = useLotQueue(page, choice, open);
  const { t } = page.said;
  const counts = q.counts.state === "ready" ? q.counts.data : null;
  // One main button on the page: adding a car has it only while nothing else asks for this person.
  const requestsWait = q.requests?.state === "failed" || waitingRequests(page, q.requests).length > 0;
  const emptyHere = counts !== null && counts.complete && counts.inStock === 0;
  const calm = !requestsWait && counts !== null && counts.complete && counts.longInStock === 0;
  return (
    <PageFrame className="space-y-7">
      <PageHead title={t("LotTitle")} note={t("LotNote")} action={!emptyHere && <AddCars q={q} main={calm} />} />
      <LotRequests q={q} />
      <LotStatus q={q} requestsWait={requestsWait} addCars={<AddCars q={q} main={!requestsWait} />} />
      <section aria-labelledby={LIST_ID}>
        <h2 id={LIST_ID} tabIndex={-1} className="sr-only">
          {t("LotList")}
        </h2>
        <LotTools q={q} />
        {!q.nothingAtAll && <CarList q={q} />}
        <Doubts q={q} />
        <PickedCars q={q} />
        {q.listed && !q.allRead && (
          <>
            <p className="mt-4 text-muted-foreground">{t(q.allHere ? "LotRestMissing" : "LotOlderMissing")}</p>
            <button type="button" disabled={q.status !== "CanLoadMore"} onClick={q.loadMore} className={cn(outlineButton, "mt-2 w-full disabled:opacity-60")}>
              {t("WorkMore")}
            </button>
          </>
        )}
      </section>
      <ListDialog q={q} />
    </PageFrame>
  );
}

function LotFailure({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <PageHead title={t("LotTitle")} />
      <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        <p className="text-lg font-bold">{t("LotFailed")}</p>
        <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>
          {t("WorkRetry")}
        </button>
      </div>
    </PageFrame>
  );
}

/** `usePaginatedQuery` throws a failed read while rendering; this says it and offers another try. */
function LotBoundary({ children }: Readonly<{ children: ReactNode }>) {
  const [attempt, setAttempt] = useState(0);
  return (
    <MoneySurfaceErrorBoundary key={attempt} fallback={<LotFailure onRetry={() => setAttempt(attempt + 1)} />}>
      {children}
    </MoneySurfaceErrorBoundary>
  );
}

/** One dealership's cars. What this person chose to see or opened is kept here, above the part that starts over. */
function LotOfOrg({ page }: Readonly<{ page: LotPage }>) {
  const choice = useLotChoice(page.orgId, page.said.t);
  // The page of one car leads here to answer what waits on it.
  const answers = useSearchParams().get("approvals") === "true" && page.access.edit;
  const [dialog, setDialog] = useState<LotDialog | null>(answers ? { kind: "approvals" } : null);
  const open: OpenDialog = { dialog, setDialog };
  return (
    <>
      <LotBoundary>
        <Lot page={page} choice={choice} open={open} />
      </LotBoundary>
      <CarDialogs access={page.access} open={open} />
    </>
  );
}

/** Every car of the dealership: which have been here too long, what waits for an answer, and the list itself. */
export function VehicleLot() {
  const { activeOrgId } = useOrg();
  const { membership, hasPermission } = usePermissions();
  const { t, locale } = useLanguage();
  // Null for someone who may not see the settings: the server's own defaults then apply. Undefined is not an answer
  // yet, and an amount in a guessed currency would be wrong.
  const settings = useOrgSettings();
  const now = useNow();
  if (!activeOrgId || !membership || settings === undefined) return <LotBones />;
  const access: LotAccess = {
    create: hasPermission(P.CREATE_VEHICLES),
    askCreate: hasPermission(P.CREATE_VEHICLES_REQUEST),
    edit: hasPermission(P.EDIT_VEHICLES),
    askEdit: hasPermission(P.EDIT_VEHICLES_REQUEST),
    remove: hasPermission(P.DELETE_VEHICLES),
    cost: hasPermission(P.VIEW_COST_PRICE),
  };
  const page: LotPage = {
    orgId: activeOrgId,
    access,
    said: { t, locale, now, timeZone: resolveOrgTimeZone(settings?.timezone), currency: settings?.currency || "JOD" },
  };
  return <LotOfOrg key={activeOrgId} page={page} />;
}
