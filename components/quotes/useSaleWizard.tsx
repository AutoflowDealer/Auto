"use client";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { SalesWizard, type WizardDraft } from "@/components/sales/SalesWizard";
import { useNewSaleLink } from "@/components/sales/useNewSaleLink";
import { buildInitialDraftFromApproval } from "@/components/sales/wizard/approvalResume";
import type { PaymentType, WizardData, WizardLaunchSeed } from "@/components/sales/wizard/types";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import type { QuoteAccess } from "./quoteWords";
import type { Approval, Draft } from "./UnfinishedSale";

type Seed = Partial<WizardData> & WizardLaunchSeed;
type Vehicle = FunctionReturnType<typeof api.vehicles.get>;

/** The wizard as it was opened. */
type Opened = { type: PaymentType; initial?: Seed; resume?: WizardDraft; fromLink?: boolean; customerId?: string };

/** What the address asks the new sale to start from. */
export type Prefill = {
  kind: "customer" | "lead" | "car" | "likeCar";
  /** The customer's or the car's name, once it is known. */
  name?: string;
  loading: boolean;
};

function prefillOf(
  { leadId, customerId, vehicleId, likeId }: Record<"leadId" | "customerId" | "vehicleId" | "likeId", string | null>,
  customer: { firstName: string; lastName: string } | null | undefined,
  likeCar: Vehicle | undefined,
  loading: boolean,
): Prefill | null {
  if (likeId) return { kind: "likeCar", name: likeCar && `${likeCar.year} ${likeCar.make} ${likeCar.model}`, loading };
  if (customer) return { kind: "customer", name: `${customer.firstName} ${customer.lastName}`, loading };
  if (leadId || customerId) return { kind: "lead", loading };
  return vehicleId ? { kind: "car", loading } : null;
}

/**
 * Every way into the sales wizard from this page: the two buttons, a link that names a customer, a lead
 * or a car, `?new=`, the unfinished sale and an approved request. The wizard itself is not this page's.
 */
export function useSaleWizard(orgId: Id<"organizations">, access: Pick<QuoteAccess, "customers" | "vehicles">) {
  const settings = useOrgSettings();
  const draft = useQuery(api.wizardDrafts.getMyDraft, { orgId });
  const [opened, setOpened] = useState<Opened | null>(null);
  const types: readonly string[] = settings?.enabledPaymentTypes ?? ["CASH", "INSTALLMENT"];

  const search = useSearchParams();
  const leadId = search.get("leadId");
  const customerId = search.get("customerId");
  const vehicleId = search.get("vehicleId");
  // From a sold car's "Source another like this": it fills the form for a car that is not in stock yet.
  const likeId = search.get("sourceLikeVehicleId");
  const customer = useQuery(
    api.customers.get,
    customerId && access.customers ? { orgId, customerId: customerId as Id<"customers"> } : "skip",
  );
  const likeCar = useQuery(
    api.vehicles.get,
    likeId && access.vehicles ? { orgId, vehicleId: likeId as Id<"vehicles"> } : "skip",
  );
  // The wizard takes its first values once, when it opens, so it does not open before they are here.
  const likeLoading = !!likeId && access.vehicles && likeCar === undefined;
  const customerLoading = !!customerId && access.customers && customer === undefined;

  // Only a new sale takes the customer the address names; a resumed one never does.
  const linkedCustomerId = access.customers ? customerId ?? undefined : undefined;

  function seed(): Seed | undefined {
    if (!leadId && !customerId && !vehicleId && !likeId) return undefined;
    return {
      vehicleId: vehicleId ?? undefined,
      leadId: leadId ?? undefined,
      sourceLikeVehicle: likeCar
        ? {
            make: likeCar.make,
            model: likeCar.model,
            year: likeCar.year,
            trim: likeCar.trim,
            color: likeCar.color,
            fuelType: likeCar.fuelType,
            transmission: likeCar.transmission,
          }
        : undefined,
    };
  }

  // A switched-off type, or an unfinished sale of the other type that a new one
  // would replace, leaves the person on this page to choose.
  useNewSaleLink({
    orgId,
    ready: settings !== undefined && draft !== undefined && !likeLoading && !customerLoading,
    open: (type) => {
      const unfinishedOther = !!draft && draft.currentStep > 1 && draft.paymentType !== type;
      if (types.includes(type) && !unfinishedOther) setOpened({ type, initial: seed(), customerId: linkedCustomerId, fromLink: true });
    },
  });

  const wizard: ReactNode = opened && (
    <SalesWizard
      paymentType={opened.type}
      onClose={() => setOpened(null)}
      initialDraft={opened.initial}
      resumeDraft={opened.resume}
      initialCustomerId={opened.customerId}
      saveOnOpen={!opened.fromLink}
    />
  );
  return {
    wizard,
    draft,
    types,
    prefill: prefillOf({ leadId, customerId, vehicleId, likeId }, customer, likeCar, likeLoading || customerLoading),
    /** A new sale waits only for the car it copies, as its form reads that once. */
    blocked: likeLoading,
    start: (type: PaymentType) => setOpened({ type, initial: seed(), customerId: linkedCustomerId }),
    resume: (saved: Draft) =>
      setOpened({
        type: saved.paymentType as PaymentType,
        resume: {
          paymentType: saved.paymentType as PaymentType,
          currentStep: saved.currentStep,
          wizardData: saved.wizardData as WizardData,
          selectedCustomerId: saved.selectedCustomerId ?? null,
          savedAt: saved.savedAt,
        },
      }),
    resumeRequest: ({ vehicleId: car, wizardSnapshot }: Approval) => {
      if (!wizardSnapshot) return;
      setOpened({
        type: wizardSnapshot.paymentType as PaymentType,
        initial: buildInitialDraftFromApproval(car, wizardSnapshot),
      });
    },
  };
}
