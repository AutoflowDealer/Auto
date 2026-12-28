"use client";
import { memo, useEffect, useState, type ReactNode } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

export type Cars = FunctionReturnType<typeof api.vehicles.listAll>;
export type Team = FunctionReturnType<typeof api.memberships.list>["page"];
export type Banks = FunctionReturnType<typeof api.expenses.listPaymentBankOptions>;
/** A list a window offers: undefined while it is read, null when it could not be. */
export type Offered<T> = T | null | undefined;
type OnRead<T> = (list: Offered<T>) => void;
type ReadProps<T> = Readonly<{ orgId: Id<"organizations">; onRead: OnRead<T> }>;

/**
 * The lists an expense window offers. `useQuery` throws a failure while rendering, so each is read beside the form and
 * not in it: what was typed stays, and the window says which list is missing. The `on…` functions must stay the same.
 */
export function ExpenseLists({ orgId, needsCars, needsBank, onCars, onTeam, onBanks }: Readonly<{
  orgId: Id<"organizations">;
  needsCars: boolean;
  needsBank: boolean;
  onCars: OnRead<Cars>;
  onTeam: OnRead<Team>;
  onBanks: OnRead<Banks>;
}>) {
  return (
    <>
      {needsCars && (
        <MayFail list="cars" onFailed={onCars}>
          <CarsRead orgId={orgId} onRead={onCars} />
        </MayFail>
      )}
      <MayFail list="team" onFailed={onTeam}>
        <TeamRead orgId={orgId} onRead={onTeam} />
      </MayFail>
      {needsBank && (
        <MayFail list="banks" onFailed={onBanks}>
          <BanksRead orgId={orgId} onRead={onBanks} />
        </MayFail>
      )}
    </>
  );
}

// Memoised: a list handed up renders the window again, and that must not read as a new list.
const CarsRead = memo(function CarsRead({ orgId, onRead }: ReadProps<Cars>) {
  const cars = useQuery(api.vehicles.listAll, { orgId, status: "AVAILABLE" });
  useEffect(() => onRead(cars), [cars, onRead]);
  return null;
});

const TeamRead = memo(function TeamRead({ orgId, onRead }: ReadProps<Team>) {
  const { results } = usePaginatedQuery(api.memberships.list, { orgId }, { initialNumItems: 100 });
  useEffect(() => onRead(results), [results, onRead]);
  return null;
});

const BanksRead = memo(function BanksRead({ orgId, onRead }: ReadProps<Banks>) {
  const banks = useQuery(api.expenses.listPaymentBankOptions, { orgId });
  useEffect(() => onRead(banks), [banks, onRead]);
  return null;
});

type FailedProps = Readonly<{ list: "cars" | "team" | "banks"; onFailed: (none: null) => void }>;

/** One read. When it fails, a sentence and another try stand in its place. */
function MayFail({ list, onFailed, children }: FailedProps & Readonly<{ children: ReactNode }>) {
  const [attempt, setAttempt] = useState(0);
  return (
    <OptionalWidgetBoundary
      widget={`expense-${list}`}
      resetKey={String(attempt)}
      fallback={<NotRead list={list} onFailed={onFailed} onRetry={() => setAttempt(attempt + 1)} />}
    >
      {children}
    </OptionalWidgetBoundary>
  );
}

function NotRead({ list, onFailed, onRetry }: FailedProps & Readonly<{ onRetry: () => void }>) {
  const { t } = useLanguage();
  useEffect(() => onFailed(null), [onFailed]);
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-(--show-panel) px-4 py-3 sm:col-span-full">
      <p className="min-w-0">{t(`SpendNotRead_${list}`)}</p>
      <button type="button" onClick={onRetry} className={cn(outlineButton, "shrink-0")}>
        {t("WorkRetry")}
      </button>
    </div>
  );
}
