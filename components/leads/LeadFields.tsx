"use client";
import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { CarField, CustomerField, FindFailed, OtherPeople } from "@/components/tasks/TaskDialog";
import { SelectField } from "@/components/tasks/TaskFields";
import { leadSource } from "./leadDisplay";
import type { Lead } from "./leadView";
import type { LeadPage } from "./useLeadReads";

export type Person = { id: Id<"users">; name: string };

/** Each search reads on its own: when one is not working the rest of the form still is. */
export function LeadCustomerField({ orgId, chosen, onChoose, error }: Readonly<{
  orgId: Id<"organizations">;
  chosen: { id: Id<"customers">; name: string } | null;
  onChoose: (customer: { id: Id<"customers">; name: string } | null) => void;
  error?: string;
}>) {
  const { t } = useLanguage();
  return (
    <OptionalWidgetBoundary widget="lead-customer-search" fallback={<FindFailed label={t("ProspectWho")} />}>
      <CustomerField wide required label={t("ProspectWho")} orgId={orgId} chosen={chosen} onChoose={onChoose} error={error} />
    </OptionalWidgetBoundary>
  );
}

export function LeadCarField({ orgId, chosen, onChoose, required, error }: Readonly<{
  orgId: Id<"organizations">;
  chosen: Lead["car"];
  onChoose: (car: Lead["car"]) => void;
  required?: boolean;
  error?: string;
}>) {
  const { t } = useLanguage();
  return (
    <OptionalWidgetBoundary widget="lead-car-search" fallback={<FindFailed label={t("ProspectWhichCar")} />}>
      <CarField wide forSale required={required} label={t("ProspectWhichCar")} orgId={orgId} chosen={chosen} onChoose={onChoose} error={error} />
    </OptionalWidgetBoundary>
  );
}

/** What stands in while the dealership has not set up its own list. */
const USUAL_SOURCES = ["Walk-in", "Website", "Facebook", "Instagram", "Referral", "Phone", "Other"];

/**
 * How they reached us: the dealership's own list, nothing before it is known, and the usual one where
 * none was set up. What the lead already says stays a choice: automations write sources nobody configured.
 */
export function SourceField({ orgId, value, onChange, kept, error }: Readonly<{
  orgId: Id<"organizations">;
  value: string;
  onChange: (value: string) => void;
  kept?: string;
  error?: string;
}>) {
  const { t, locale } = useLanguage();
  const configured = useQuery(api.orgLeadSources.listForLeads, { orgId });
  const labels = configured === null ? USUAL_SOURCES : (configured ?? []).map(({ label }) => label);
  const shown = kept && !labels.includes(kept) ? [kept, ...labels] : labels;
  const options = shown.map((label) => [label, leadSource(label, locale)] as const);
  return (
    <SelectField
      label={t("ProspectSource")}
      value={value}
      onChange={onChange}
      options={value || options.length === 0 ? options : [["", t("ProspectChoose")], ...options]}
      error={error}
    />
  );
}

/** The team, for someone who may see it. `failed` when it could not be read: a form can still save without it. */
export function Team({ orgId, access, known, children }: Pick<LeadPage, "orgId" | "access"> & Readonly<{
  known: readonly Person[];
  children: (people: readonly Person[], failed: boolean) => ReactNode;
}>) {
  if (!access.people) return children(known, false);
  return (
    <OptionalWidgetBoundary widget="lead-people" fallback={children(known, true)}>
      <OtherPeople orgId={orgId} known={known}>
        {(people) => children(people, false)}
      </OtherPeople>
    </OptionalWidgetBoundary>
  );
}

/** Whoever has the lead now stays a choice, also when they are not among the people read. */
export const sellersKnown = (lead?: Lead): Person[] => (lead?.seller ? [{ ...lead.seller }] : []);
