"use client";
import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useQueries, useQuery, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { SalesWizard, type WizardDraft } from "@/components/sales/SalesWizard";
import { useNewSaleLink } from "@/components/sales/useNewSaleLink";
import { approvedPayment, buildInitialDraftFromApproval } from "@/components/sales/wizard/approvalResume";
import type { PaymentType, WizardData, WizardLaunchSeed } from "@/components/sales/wizard/types";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import type { QuoteAccess } from "./quoteWords";
import type { Approval, Draft } from "./UnfinishedSale";

type Seed = Partial<WizardData> & WizardLaunchSeed;
type Vehicle = FunctionReturnType<typeof api.vehicles.get>;

/** The wizard as it was opened. */
type Opened = { payment: PaymentType | null; initial?: Seed; resume?: WizardDraft; customerId?: string };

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
 * Every way into the sales wizard from this page: the button, a link that names a customer, a lead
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
  const customerReads = useMemo(
    (): RequestForQueries => customerId && access.customers
      ? { read: { query: api.customers.get, args: { orgId, customerId: customerId as Id<"customers"> } } }
      : {},
    [orgId, customerId, access.customers],
  );
  const carReads = useMemo(
    (): RequestForQueries => likeId && access.vehicles
      ? { read: { query: api.vehicles.get, args: { orgId, vehicleId: likeId as Id<"vehicles"> } } }
      : {},
    [orgId, likeId, access.vehicles],
  );
  const customer = useQueries(customerReads).read as FunctionReturnType<typeof api.customers.get> | Error | undefined;
  const car = useQueries(carReads).read as Vehicle | Error | undefined;
  const likeCar = car instanceof Error ? undefined : car;
  // The wizard takes its first values once, when it opens, so it does not open before they are here.
  const likeLoading = !!likeId && access.vehicles && car === undefined;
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

  const start = (payment: PaymentType | null) => setOpened({ payment, initial: seed(), customerId: linkedCustomerId });

  // The wizard itself asks about an unfinished sale before anything replaces it. A way to pay
  // that is switched off is not chosen for the person: the wizard asks.
  useNewSaleLink({
    orgId,
    ready: settings !== undefined && !likeLoading && !customerLoading,
    open: (payment) => types.length > 0 && start(payment && types.includes(payment) ? payment : null),
  });

  const wizard: ReactNode = opened && (
    <SalesWizard
      paymentType={opened.payment}
      onClose={() => setOpened(null)}
      initialDraft={opened.initial}
      resumeDraft={opened.resume}
      initialCustomerId={opened.customerId}
    />
  );
  return {
    wizard,
    draft,
    types,
    prefill: prefillOf({ leadId, customerId, vehicleId, likeId }, customer instanceof Error ? null : customer, likeCar, likeLoading || customerLoading),
    /** A new sale waits only for the car it copies, as its form reads that once. */
    blocked: likeLoading,
    start: () => start(null),
    resume: (saved: Draft) =>
      setOpened({
        payment: null,
        resume: {
          id: saved._id,
          paymentType: saved.paymentType,
          currentStep: saved.currentStep,
          wizardData: saved.wizardData as WizardData,
          selectedCustomerId: saved.selectedCustomerId ?? null,
          savedAt: saved.savedAt,
        },
      }),
    resumeRequest: ({ vehicleId: car, wizardSnapshot }: Approval) => {
      if (!wizardSnapshot) return;
      // No customer: an approval belongs to a car and a price, not to a person (D3).
      setOpened({ payment: approvedPayment(wizardSnapshot), initial: buildInitialDraftFromApproval(car, wizardSnapshot) });
    },
  };
}
