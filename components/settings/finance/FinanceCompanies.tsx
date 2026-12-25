"use client";
import { useMemo, useState } from "react";
import { useQueries, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { BillShape } from "@/components/page-kit/CarShape";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { EmptyList, ListBones, SettingsList } from "@/components/settings/SettingsList";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCurrency } from "@/hooks/useCurrency";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { translateCustomerStatusLabel } from "@/lib/i18n/defaultLabels";
import { CompanyRow, type CompanyQuestion } from "./CompanyRow";
import type { Company, Kinds } from "./companyTerms";
import { ExampleTable } from "./ExampleTable";
import { FeeDialog } from "./FeeDialog";
import { NeededNow } from "./NeededNow";
import { Papers } from "./Papers";
import { BringBackDialog, StopDialog } from "./StopDialogs";
import { AddCompanyDialog, TermsDialog } from "./TermsDialog";

/** The dealership's own kinds of customer work, as the team reads them. Failing, they leave the companies on the page. */
function useShownKinds(orgId: Id<"organizations">): Kinds {
  const { locale } = useLanguage();
  // `useQuery` would throw a failure at the whole page; `useQueries` hands it back, and asks for a stable object.
  const asked = useMemo(() => ({ kinds: { query: api.orgCustomerStatuses.list, args: { orgId } } }), [orgId]);
  const kinds: FunctionReturnType<typeof api.orgCustomerStatuses.list> | Error | undefined = useQueries(asked).kinds;
  if (kinds instanceof Error) return null;
  return kinds?.filter((kind) => kind.isActive).map(({ _id, label }) => ({ id: _id, name: translateCustomerStatusLabel(label, locale) }));
}

/** The dealership's currency; undefined until its settings have answered, while `useCurrency` already says JOD. */
function useKnownCurrency(): string | undefined {
  const { code } = useCurrency();
  return useOrgSettings() === undefined ? undefined : code;
}

/** The dialog a company's button opens. */
export function CompanyDialog({ what, company, ...shared }: Readonly<{
  what: CompanyQuestion;
  company: Company;
  orgId: Id<"organizations">;
  companies: readonly Company[];
  kinds: Kinds;
  currency: string;
  onClose: () => void;
}>) {
  const { orgId, kinds, currency, onClose } = shared;
  switch (what) {
    case "terms":
      return <TermsDialog company={company} {...shared} />;
    case "fee":
      return <FeeDialog company={company} orgId={orgId} currency={currency} onClose={onClose} />;
    case "stop":
      return <StopDialog company={company} orgId={orgId} kinds={kinds} currency={currency} onClose={onClose} />;
    case "back":
      return <BringBackDialog company={company} orgId={orgId} kinds={kinds} onClose={onClose} />;
  }
}

type Asking = { what: "add" } | { what: CompanyQuestion; company: Company };

export function FinanceCompanies({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const companies = useQuery(api.finance.listCompanies, { orgId });
  const currency = useKnownCurrency();
  const kinds = useShownKinds(orgId);
  const [asking, setAsking] = useState<Asking | null>(null);
  const ask = (what: CompanyQuestion, company: Company) => setAsking({ what, company });
  const addButton = (look: string) => (
    <button type="button" onClick={() => setAsking({ what: "add" })} className={look}>
      {t("FinCoAdd")}
    </button>
  );
  // Until both are known there is no amount to show, and no dialog to write one in.
  const shared = companies && currency !== undefined && { orgId, companies, kinds, currency, onClose: () => setAsking(null) };
  return (
    <>
      <PageHead title={t("FinCoTitle")} note={t("FinCoNote")} action={shared && companies.length ? addButton(outlineButton) : undefined} />
      {!shared && <ListBones />}
      {shared && companies.length === 0 && (
        <EmptyList
          picture={
            <>
              <BillShape tone="idle" />
              <BillShape tone="accent" />
              <BillShape tone="idle" />
            </>
          }
          title={t("FinCoEmptyTitle")}
          note={t("FinCoEmptyNote")}
        >
          {addButton(mainButton)}
        </EmptyList>
      )}
      {shared && companies.length > 0 && (
        <>
          <NeededNow orgId={orgId} companies={companies} kinds={kinds} onAsk={ask} />
          <SettingsList>
            {companies.map((company) => (
              <CompanyRow key={company._id} company={company} kinds={kinds} currency={shared.currency} onAsk={(what) => ask(what, company)} />
            ))}
          </SettingsList>
          <ExampleTable companies={companies} kinds={kinds} currency={shared.currency} />
        </>
      )}
      <LoadBoundary failed={t("FinCoPapersFailed")}>
        <Papers orgId={orgId} companies={companies} />
      </LoadBoundary>
      {/* Last in every state, so a dialog stays when the first company turns an empty page into a list. */}
      {shared && asking?.what === "add" && <AddCompanyDialog {...shared} />}
      {shared && asking && asking.what !== "add" && (
        <CompanyDialog
          {...shared}
          what={asking.what}
          company={shared.companies.find((one) => one._id === asking.company._id) ?? asking.company}
        />
      )}
    </>
  );
}
