"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { LastSales } from "@/components/quotes/LastSales";
import { OlderQuotes } from "@/components/quotes/OlderQuotes";
import { QuoteDialogs, type QuoteDialog } from "@/components/quotes/QuoteDialogs";
import type { RowContext } from "@/components/quotes/QuoteRow";
import { QuotesBoard } from "@/components/quotes/QuotesBoard";
import type { OpenQuote, QuoteAccess, Scope } from "@/components/quotes/quoteWords";
import { SellDirect } from "@/components/quotes/SellDirect";
import { AskedManager, SaleQuestionDialog, UnfinishedSale, type SaleQuestion } from "@/components/quotes/UnfinishedSale";
import { usePrintQuote } from "@/components/quotes/usePrintQuote";
import { useSaleWizard, type Prefill } from "@/components/quotes/useSaleWizard";
import { SaleTrailDialog } from "@/components/sales/SaleTrailDialog";
import { pressed, quietLink } from "@/components/tasks/TaskBoard";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { PERMISSIONS as P } from "@/lib/permissions";
import { cn } from "@/lib/utils";

export default function SalesHomePage() {
  return (
    <RoleGuard permissions={[P.VIEW_SALES]}>
      <SalesHome />
    </RoleGuard>
  );
}

function SalesHome() {
  const { activeOrgId } = useOrg();
  const { hasPermission, isOwner } = usePermissions();
  if (!activeOrgId) return null;
  const may = (permission: string) => isOwner || hasPermission(permission);
  const access: QuoteAccess = {
    sell: may(P.CREATE_SALES),
    vehicles: may(P.VIEW_VEHICLES),
    customers: may(P.VIEW_CUSTOMERS),
    deposits: may(P.CONFIRM_FINANCE_DISBURSEMENT),
  };
  return <SalesPage key={activeOrgId} orgId={activeOrgId} access={access} />;
}

/**
 * A notification's `?highlightId=` opens that sale. The server resolves it, because older
 * notifications may carry something that is not a sale. The trail names the car, so it opens only
 * for a person who may see cars.
 */
function useSaleTrail(orgId: Id<"organizations">, allowed: boolean) {
  const [sale, setSale] = useState<Id<"sales"> | null>(null);
  const highlightId = useSearchParams().get("highlightId");
  const highlighted = useQuery(api.sales.resolveSaleHighlight, allowed && highlightId ? { orgId, highlightId } : "skip");
  useEffect(() => {
    if (highlighted) setSale(highlighted);
  }, [highlighted]);
  return [sale, setSale] as const;
}

function SalesPage({ orgId, access }: { orgId: Id<"organizations">; access: QuoteAccess }) {
  const { t, locale } = useLanguage();
  const wording: Wording = { t, locale: locale === "ar" ? "ar" : "en" };
  const money = useMoneyDisplay();
  const sale = useSaleWizard(orgId, access);
  const paper = usePrintQuote(orgId, wording);
  const [trail, setTrail] = useSaleTrail(orgId, access.vehicles);
  const [now] = useState(() => Date.now());
  const older = useSearchParams().get("view") === "old" && access.customers;
  // Whoever records sales carries on everyone's quotes; the others start with their own.
  const [scope, setScope] = useState<Scope>(access.sell ? "team" : "mine");
  // Above everything that reloads, so that what is being answered or typed stays.
  const [dialog, setDialog] = useState<QuoteDialog | null>(null);
  const [question, setQuestion] = useState<SaleQuestion | null>(null);
  const [selling, setSelling] = useState<OpenQuote | null>(null);

  // Both take the whole page, as the wizard always has.
  if (sale.wizard) return sale.wizard;
  if (selling?.customerId)
    return (
      <SellDirect
        orgId={orgId}
        quote={selling}
        customerId={selling.customerId}
        vehicles={access.vehicles}
        t={t}
        onClose={() => setSelling(null)}
      />
    );

  const context: Omit<RowContext, "price"> = {
    orgId,
    wording,
    access,
    now,
    named: scope === "team",
    open: setDialog,
    sell: setSelling,
    print: paper.print,
    printing: paper.printing,
  };
  const priceIn = (currency: string) => (amount: number) => money.format(amount, currency);
  const launch = <LaunchButtons types={sale.types} blocked={sale.blocked} onStart={sale.start} t={t} />;
  const switcher = access.customers && (
    <div role="group" aria-label={t("QuoWhose")} className="flex flex-wrap gap-2">
      {(["mine", "team"] as const).map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={scope === one}
          onClick={() => setScope(one)}
          className={cn(outlineButton, pressed)}
        >
          {t(one === "mine" ? "WorkMine" : "WorkTeam")}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <PageFrame className="space-y-6">
        {older ? (
          <>
            <PageHead
              title={t("QuoOlder")}
              note={t("QuoOlderNote")}
              action={
                <Link href={`/${orgId}/sales`} className={outlineButton}>
                  {t("QuoBackToQuotes")}
                </Link>
              }
            />
            {switcher}
            <OlderQuotes key={scope} scope={scope} context={context} priceIn={priceIn} />
          </>
        ) : (
          <>
            <PageHead title={t("QuoTitle")} note={t("QuoNote")} action={!sale.prefill && launch} />
            {sale.prefill && (
              <PrefillPanel prefill={sale.prefill} t={t}>
                {launch}
              </PrefillPanel>
            )}
            {sale.draft && (
              <UnfinishedSale draft={sale.draft} wording={wording} now={now} onResume={sale.resume} onAsk={setQuestion} />
            )}
            {access.vehicles && (
              <LoadBoundary failed={t("QuoAskedFailed")}>
                <AskedManager
                  orgId={orgId}
                  wording={wording}
                  price={(amount) => money.format(amount)}
                  onResume={sale.resumeRequest}
                  onAsk={setQuestion}
                />
              </LoadBoundary>
            )}
            {access.customers ? (
              <>
                {switcher}
                <LoadBoundary key={scope} failed={t("QuoFailed")}>
                  <QuotesBoard
                    scope={scope}
                    unfinished={sale.draft === undefined ? undefined : sale.draft !== null}
                    context={context}
                    priceIn={priceIn}
                  />
                </LoadBoundary>
              </>
            ) : (
              <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
                <p className="font-bold">{t("QuoCustomersOnly")}</p>
                <p className="text-muted-foreground">{t("QuoCustomersOnlyNote")}</p>
              </div>
            )}
            <div>
              {access.vehicles && (
                <LastSales orgId={orgId} wording={wording} price={(amount) => money.format(amount)} onOpen={setTrail} />
              )}
              {access.customers && (
                <Link prefetch={false} href={`/${orgId}/sales?view=old`} className={cn(quietLink, "mt-3")}>
                  {t("QuoOlder")}
                </Link>
              )}
            </div>
          </>
        )}
      </PageFrame>
      {dialog && <QuoteDialogs dialog={dialog} orgId={orgId} context={context} onClose={() => setDialog(null)} />}
      {question && <SaleQuestionDialog question={question} orgId={orgId} t={t} onClose={() => setQuestion(null)} />}
      {access.vehicles && <SaleTrailDialog saleId={trail} open={!!trail} onOpenChange={(open) => !open && setTrail(null)} />}
      {paper.paper}
    </>
  );
}

const LAUNCH = [
  { type: "CASH", id: "btn-new-cash-sale", label: "QuoNewCash" },
  { type: "INSTALLMENT", id: "btn-new-installment-sale", label: "QuoNewFinanced" },
] as const;

/** Both ways to sell, one press each: neither is the usual one. */
function LaunchButtons({ types, blocked, onStart, t }: Readonly<{
  types: readonly string[];
  blocked: boolean;
  onStart: (type: (typeof LAUNCH)[number]["type"]) => void;
  t: Wording["t"];
}>) {
  return (
    <div className="flex flex-wrap gap-2.5 max-sm:w-full">
      {LAUNCH.filter(({ type }) => types.includes(type)).map(({ type, id, label }) => (
        <button
          key={id}
          id={id}
          type="button"
          disabled={blocked}
          onClick={() => onStart(type)}
          className={cn(outlineButton, "disabled:opacity-60 max-sm:flex-1")}
        >
          {t(label)}
        </button>
      ))}
    </div>
  );
}

const PREFILL = { customer: "QuoForCustomer", lead: "QuoForLead", car: "QuoForCar", likeCar: "QuoLikeCar" } as const;

/** Whom or what the new sale is for, when the page was opened from there. */
function PrefillPanel({ prefill, t, children }: Readonly<{ prefill: Prefill; t: Wording["t"]; children: React.ReactNode }>) {
  const { kind, name } = prefill;
  // A copied car whose details are not here, or not this person's to see, is still a car.
  const sentence = t(kind === "likeCar" && !name ? "QuoForCar" : PREFILL[kind]);
  return (
    <StatusPanel id="quotes-prefill" sentence={sentence} values={name ? { name, car: name } : {}}>
      {kind === "likeCar" && (
        <p className="mb-4 max-w-[62ch]">{t(prefill.loading ? "QuoLikeCarLoading" : "QuoLikeCarNote")}</p>
      )}
      {children}
    </StatusPanel>
  );
}
