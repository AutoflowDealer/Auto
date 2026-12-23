import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { leadDate } from "./leadDates";
import { leadSource } from "./leadDisplay";
import type { Lead } from "./leadView";
import type { LeadSaid } from "./useLeadReads";

type Customer = FunctionReturnType<typeof api.leads.get>["customer"];

/** How to reach them, how they reached us, and who looks after them. */
export function LeadContactPanel({ customer, lead, said }: Readonly<{ customer: Customer; lead: Lead; said: LeadSaid }>) {
  const { t, locale } = said;
  const missing = <span className="text-muted-foreground">{t("ProspectNotRecorded")}</span>;
  const facts: readonly (readonly [string, ReactNode])[] = [
    [t("ProspectPhone"), lead.phone ? <bdi dir="ltr">{lead.phone}</bdi> : missing],
    ...(customer?.whatsapp && customer.whatsapp !== lead.phone ? [[t("WhatsApp"), <bdi key="w" dir="ltr">{customer.whatsapp}</bdi>] as const] : []),
    [t("ProspectEmail"), lead.email ? <bdi dir="ltr">{lead.email}</bdi> : missing],
    [t("ProspectAddress"), customer?.address ? <bdi>{customer.address}</bdi> : missing],
    [t("ProspectSource"), leadSource(lead.source, locale) || missing],
    [t("ProspectSeller"), lead.seller ? <bdi>{lead.seller.name || t("Unknown")}</bdi> : t("ProspectNobody")],
    [t("ProspectAdded"), leadDate(lead.addedAt, locale)],
    ...(lead.note ? [[t("ProspectNote"), <span key="n" dir="auto" className="block whitespace-pre-wrap">{lead.note}</span>] as const] : []),
  ];
  return (
    <dl>
      {facts.map(([name, value]) => (
        <div key={name} className="grid gap-x-4 border-t py-2.5 first:border-t-0 @min-[480px]:grid-cols-[12.5rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
