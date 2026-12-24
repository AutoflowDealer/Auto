"use client";
import { useMemo } from "react";
import { useQueries, useQuery, type RequestForQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import type { PaymentType, VehicleLineItem } from "../types";
import { effectivePayment, isSeveralCars, type CarVerdict, type LiveFacts, type SaleState } from "../readiness";

const BOTH_TYPES: readonly PaymentType[] = ["CASH", "INSTALLMENT"];

/** The dealership's ways to pay; undefined until its settings are read. */
export function useEnabledTypes(): LiveFacts["types"] {
  const settings = useOrgSettings();
  const enabled = settings?.enabledPaymentTypes;
  return useMemo(() => {
    if (settings === undefined) return undefined;
    return enabled ? BOTH_TYPES.filter((type) => enabled.includes(type)) : BOTH_TYPES;
  }, [settings, enabled]);
}

/** Everything that was asked, so an answer to a lighter question never stands in for the full one. */
const verdictKey = (vehicleId: string, salePrice: number, livenessOnly: boolean) =>
  `${vehicleId}|${salePrice}|${livenessOnly}`;

/**
 * The server's verdict for each car at its price. Read through `useQueries`, so
 * a failed read is a value the wizard can name instead of a crash, and each
 * answer carries the car and price it was asked for.
 */
function useCarVerdicts(
  orgId: Id<"organizations"> | null | undefined,
  lines: readonly VehicleLineItem[],
  livenessOnly: boolean
): CarVerdict[] {
  const asked = JSON.stringify(
    lines.filter((line) => line.vehicleId && line.unitPrice >= 1).map((line) => [line.vehicleId, line.unitPrice])
  );
  const requests = useMemo((): RequestForQueries => {
    if (!orgId) return {};
    const cars = JSON.parse(asked) as [string, number][];
    return Object.fromEntries(
      cars.map(([vehicleId, salePrice]) => [
        verdictKey(vehicleId, salePrice, livenessOnly),
        {
          query: api.approvals.profitApprovalStatus,
          args: { orgId, vehicleId: vehicleId as Id<"vehicles">, salePrice, ...(livenessOnly ? { livenessOnly: true } : {}) },
        },
      ])
    );
  }, [orgId, asked, livenessOnly]);
  const answers = useQueries(requests);

  return useMemo(
    () =>
      (JSON.parse(asked) as [string, number][]).flatMap(([vehicleId, salePrice]): CarVerdict[] => {
        const answer: unknown = answers[verdictKey(vehicleId, salePrice, livenessOnly)];
        if (answer === undefined) return [];
        const car = { vehicleId, salePrice, livenessOnly };
        if (answer instanceof Error) return [{ ...car, status: "UNREADABLE" }];
        if (answer === null) return [{ ...car, status: "NOT_FOUND" }];
        return [{ ...car, ...(answer as Omit<CarVerdict, keyof typeof car>) }];
      }),
    [answers, asked, livenessOnly]
  );
}

/** Everything the wizard's one rule (`readiness`) needs to know from the server. */
export function useSaleFacts(
  orgId: Id<"organizations"> | null | undefined,
  sale: SaleState,
  customer: LiveFacts["customer"]
): LiveFacts {
  const types = useEnabledTypes();
  const payment = effectivePayment(sale.payment, types);
  const several = isSeveralCars(sale.draft);
  // Cash has no profit rule; before the choice the price is checked in full, to warn early.
  const verdicts = useCarVerdicts(orgId, sale.draft.lines, several || payment === "CASH");

  const financed = payment === "INSTALLMENT" && !several;
  const vehicleId = sale.draft.lines[0]?.vehicleId ?? "";
  const companies = useQuery(api.finance.listCompanies, orgId && financed ? { orgId } : "skip");
  const rows = useQuery(
    api.finance.listValuations,
    orgId && financed && vehicleId ? { orgId, vehicleId: vehicleId as Id<"vehicles"> } : "skip"
  );

  return useMemo(
    () => ({ types, verdicts, companies, valuations: rows && { vehicleId, rows }, customer }),
    [types, verdicts, companies, rows, vehicleId, customer]
  );
}
