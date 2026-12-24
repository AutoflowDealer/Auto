import type { ReactNode } from "react";
import Link from "next/link";
import { nameOf } from "@/components/customers/customerView";
import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { Part } from "@/components/vehicles/page/CarBones";
import { dateText, ready } from "@/components/vehicles/page/carPage";
import { Record, RecordList, Records } from "@/components/vehicles/page/Records";
import { translateLeadSourceLabel } from "@/lib/i18n/defaultLabels";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateLeadStage } from "@/lib/i18n/statusLabels";
import { cn } from "@/lib/utils";
import { realName, type CustomerPageProps } from "./customerPageView";
import type { CustomerRelations, Guarantor } from "./useCustomerReads";

/** What they asked about before there was a deal. Each opens for whoever may see leads. */
export function AskedRow({ orgId, access, said, parts }: CustomerPageProps) {
  const { t } = said;
  const leads = ready(parts.relations)?.leads;
  function about(lead: CustomerRelations["leads"][number]) {
    const who = realName(lead.assignedUserName);
    return [
      lead.source && interpolate(t("OneFolkFrom"), { source: isolated(translateLeadSourceLabel(lead.source, said.locale)) }),
      who ? interpolate(t("OneFolkWith"), { who: isolated(who) }) : !lead.assignedUserId && t("OneFolkNobody"),
      dateText(said, lead._creationTime),
    ];
  }
  return (
    <ClosedRow title={t("OneFolkRowAsked")} summary={leads && (leads.length === 0 ? t("OneFolkNoLeads") : counted(said, "OneFolkLeads", leads.length))}>
      <Part read={parts.relations}>
        {(relations) =>
          relations.leads.length === 0 ? (
            <p className="text-muted-foreground">{t("OneFolkNoLeads")}</p>
          ) : (
            <RecordList>
              {relations.leads.map((lead) => {
                const car = <bdi>{realName(lead.vehicleDesc) ?? t("OneFolkAnyCar")}</bdi>;
                return (
                  <Record
                    key={lead._id}
                    title={
                      access.leads ? (
                        <Link
                          prefetch={false}
                          href={`/${orgId}/leads/${lead._id}`}
                          className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
                        >
                          {car}
                        </Link>
                      ) : (
                        car
                      )
                    }
                    side={translateLeadStage(lead.stage, t)}
                    about={about(lead)}
                  >
                    {lead.notes && (
                      <p className="mt-1 whitespace-pre-line break-words">
                        <bdi>{lead.notes}</bdi>
                      </p>
                    )}
                  </Record>
                );
              })}
            </RecordList>
          )
        }
      </Part>
    </ClosedRow>
  );
}

function Details({ facts }: Readonly<{ facts: readonly (readonly [name: string, value: ReactNode])[] }>) {
  return (
    <dl className="grid gap-x-7 gap-y-3 @min-[480px]:grid-cols-2 @min-[900px]:grid-cols-3">
      {facts.map(([name, value]) => (
        <div key={name} className="min-w-0">
          <dt className="text-[0.9375rem] text-muted-foreground">{name}</dt>
          <dd className="whitespace-pre-line font-bold [overflow-wrap:anywhere]">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Where they work and what they earn. The share on instalments is the one that was saved, not one worked out here. */
export function WorkRow({ access, said, customer, open }: CustomerPageProps) {
  const { t } = said;
  const { employment, financials } = customer;
  const none = t("OneFolkWorkNone");
  const amount = (value: number | undefined) => (value === undefined ? none : money(said, value));
  return (
    <ClosedRow title={t("OneFolkRowWork")} summary={<bdi>{employment?.title || employment?.employer || (employment || financials ? "" : none)}</bdi>}>
      <Details
        facts={[
          [t("OneFolkEmployer"), employment?.employer || none],
          [t("OneFolkJob"), employment?.title || none],
          [t("OneFolkSalary"), amount(employment?.salary)],
          [t("OneFolkDebt"), amount(financials?.totalMonthlyDebt)],
          ...(financials?.dbr === undefined ? [] : [[t("OneFolkShare"), `${financials.dbr.toFixed(1)}%`] as const]),
        ]}
      />
      {access.edit && (
        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "work" })} className={cn(outlineButton, "mt-4 px-4")}>
          {t("OneFolkWorkEdit")}
        </button>
      )}
    </ClosedRow>
  );
}

export function GuarantorRow({ access, said, parts, open }: CustomerPageProps) {
  const { t } = said;
  const read = ready(parts.guarantors);
  const summary =
    read &&
    (read.length === 0 ? t("OneFolkNoGuarantor") : read.length === 1 ? <bdi>{nameOf(read[0])}</bdi> : counted(said, "OneFolkGuarantors", read.length));
  return (
    <ClosedRow title={t("OneFolkRowGuarantor")} summary={summary}>
      <Part read={parts.guarantors}>
        {(guarantors) =>
          guarantors.length === 0 ? (
            <p className="text-muted-foreground">{t("OneFolkNoGuarantor")}</p>
          ) : (
            <RecordList>
              {guarantors.map((guarantor) => {
                const name = nameOf(guarantor);
                return (
                  <Record
                    key={guarantor._id}
                    title={<bdi>{name}</bdi>}
                    about={[
                      guarantor.relationship,
                      `${t("FolkPhone")}: ${isolated(guarantor.phone)}`,
                      `${t("FolkNationalId")}: ${isolated(guarantor.nationalId)}`,
                      Boolean(guarantor.income) && interpolate(t("OneFolkIncome"), { amount: money(said, guarantor.income ?? 0) }),
                    ]}
                  >
                    {access.edit && (
                      <div className="mt-2 flex flex-wrap gap-2.5">
                        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "guarantor", guarantor })} className={cn(outlineButton, "px-4")}>
                          {interpolate(t("OneFolkGuarantorEditOne"), { name: isolated(name) })}
                        </button>
                        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "dropGuarantor", guarantor })} className={cn(outlineButton, "px-4")}>
                          {interpolate(t("OneFolkGuarantorRemoveOne"), { name: isolated(name) })}
                        </button>
                      </div>
                    )}
                  </Record>
                );
              })}
            </RecordList>
          )
        }
      </Part>
      {access.edit && (
        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "guarantor", guarantor: null })} className={cn(outlineButton, "mt-3 px-4")}>
          {t("OneFolkGuarantorAdd")}
        </button>
      )}
    </ClosedRow>
  );
}

export function ContactRow({ said, customer }: CustomerPageProps) {
  const { t } = said;
  const number = (value: string | undefined) => (value ? <span dir="ltr">{value}</span> : t("OneFolkMissing"));
  return (
    <ClosedRow title={t("OneFolkRowContact")} summary={customer.phone ? <bdi dir="ltr">{customer.phone}</bdi> : t("OneFolkNoPhone")}>
      <Details
        facts={[
          [t("FolkPhone"), number(customer.phone)],
          ...(customer.whatsapp ? [[t("OneFolkWhatsAppNumber"), number(customer.whatsapp)] as const] : []),
          [t("FolkEmail"), customer.email || t("OneFolkMissing")],
          ...(customer.nationalId ? [[t("FolkNationalId"), number(customer.nationalId)] as const] : []),
          ...(customer.address ? [[t("FolkAddress"), customer.address] as const] : []),
          [t("OneFolkSource"), customer.source ? translateLeadSourceLabel(customer.source, said.locale) : t("DirectSource")],
        ]}
      />
    </ClosedRow>
  );
}
