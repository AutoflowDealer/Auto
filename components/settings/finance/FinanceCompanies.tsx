"use client";
import { useState } from "react";
import { useQuery } from "convex/react";
import { BillShape } from "@/components/page-kit/CarShape";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { EmptyList, ListBones, SettingsList } from "@/components/settings/SettingsList";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { translateCustomerStatusLabel } from "@/lib/i18n/defaultLabels";
import { CompanyRow, type CompanyQuestion } from "./CompanyRow";
import type { Company } from "./companyTerms";
import { ExampleTable } from "./ExampleTable";
import { FeeDialog } from "./FeeDialog";
import { NeededNow } from "./NeededNow";
import { Papers } from "./Papers";
import { BringBackDialog, StopDialog } from "./StopDialogs";
import { AddCompanyDialog, TermsDialog } from "./TermsDialog";
import type { Kind } from "./WhoField";

/** The dealership's own kinds of customer work, as the team reads them; undefined while they load. */
export function useShownKinds(orgId: Id<"organizations">): Kind[] | undefined {
  const { locale } = useLanguage();
  const kinds = useQuery(api.orgCustomerStatuses.list, { orgId });
  return kinds?.filter((kind) => kind.isActive).map(({ _id, label }) => ({ id: _id, name: translateCustomerStatusLabel(label, locale) }));
}

/** The dialog a company's button opens. */
export function CompanyDialog({ what, company, ...shared }: Readonly<{
  what: CompanyQuestion;
  company: Company;
  orgId: Id<"organizations">;
  companies: readonly Company[];
  kinds: readonly Kind[] | undefined;
  onClose: () => void;
}>) {
  const { orgId, kinds, onClose } = shared;
  switch (what) {
    case "terms":
      return <TermsDialog company={company} {...shared} />;
    case "fee":
      return <FeeDialog company={company} orgId={orgId} onClose={onClose} />;
    case "stop":
      return <StopDialog company={company} orgId={orgId} onClose={onClose} />;
    case "back":
      return <BringBackDialog company={company} orgId={orgId} kinds={kinds} onClose={onClose} />;
  }
}

type Asking = { what: "add" } | { what: CompanyQuestion; company: Company };

export function FinanceCompanies({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const companies = useQuery(api.finance.listCompanies, { orgId });
  const kinds = useShownKinds(orgId);
  const [asking, setAsking] = useState<Asking | null>(null);
  const ask = (what: CompanyQuestion, company: Company) => setAsking({ what, company });
  const addButton = (look: string) => (
    <button type="button" onClick={() => setAsking({ what: "add" })} className={look}>
      {t("FinCoAdd")}
    </button>
  );
  const shared = companies && { orgId, companies, kinds, onClose: () => setAsking(null) };
  return (
    <>
      <PageHead title={t("FinCoTitle")} note={t("FinCoNote")} action={companies?.length ? addButton(outlineButton) : undefined} />
      {!companies && <ListBones />}
      {companies?.length === 0 && (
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
      {!!companies?.length && (
        <>
          <NeededNow orgId={orgId} companies={companies} kinds={kinds} onAsk={ask} />
          <SettingsList>
            {companies.map((company) => (
              <CompanyRow key={company._id} company={company} kinds={kinds} onAsk={(what) => ask(what, company)} />
            ))}
          </SettingsList>
          <ExampleTable companies={companies} />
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
