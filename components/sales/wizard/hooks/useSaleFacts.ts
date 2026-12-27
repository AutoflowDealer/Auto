"use client";
import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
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

function carsToAsk(asked: string) {
  const cars: { vehicleId: string; salePrice: number }[] = [];
  for (const [vehicleId, salePrice] of JSON.parse(asked) as [string, number][]) cars.push({ vehicleId, salePrice });
  return cars;
}

/**
 * The server's verdict for each car at its price. Read through `useQueries`, so
 * a failed read is a value the wizard can name instead of a crash, and each
 * answer carries the car and price it was asked for.
 */
function useCarVerdicts(
  orgId: Id<"organizations"> | null | undefined,
  lines: readonly VehicleLineItem[],
  livenessOnly: boolean,
  buyer: string | null,
  cashLines: SaleState["draft"]["cashLines"],
): CarVerdict[] {
  const asked = JSON.stringify(
    lines.filter((line) => line.vehicleId && line.unitPrice >= 1).map((line) => [line.vehicleId, line.unitPrice])
  );
  const cars = useMemo(() => carsToAsk(asked), [asked]);
  const intents = useMemo(() => cars.map(({ vehicleId }) => {
    const lineKey = cashLines?.find(line => line.vehicleId === vehicleId)?.lineKey;
    return buyer && lineKey ? { customerId: buyer as Id<"customers">, lineKey } : undefined;
  }), [buyer, cars, cashLines]);
  // Keyed by position, the one shape the contract comparator can follow. `useQueries`
  // reads each answer from the query and arguments under its key in this render.
  const requests = useMemo((): RequestForQueries => {
    if (!orgId) return {};
    return Object.fromEntries(
      cars.map((car, index) => [
        `car${index}`,
        {
          query: api.approvals.profitApprovalStatus,
          args: { orgId, vehicleId: car.vehicleId as Id<"vehicles">, salePrice: car.salePrice, ...(intents[index] ? { cashIntent: intents[index] } : {}), ...(livenessOnly ? { livenessOnly: true } : {}) },
        },
      ])
    );
  }, [orgId, cars, livenessOnly, intents]);
  const answers = useQueries(requests);

  return useMemo(
    () =>
      carsToAsk(asked).flatMap(({ vehicleId, salePrice }, index): CarVerdict[] => {
        const answer: unknown = answers[`car${index}`];
        if (answer === undefined) return [];
        const car = { vehicleId, salePrice, livenessOnly, cashIntent: intents[index] };
        if (answer instanceof Error) return [{ ...car, status: "UNREADABLE" }];
        if (answer === null) return [{ ...car, status: "NOT_FOUND" }];
        return [{ ...car, ...(answer as Omit<CarVerdict, keyof typeof car>) }];
      }),
    [answers, asked, livenessOnly, intents]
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
  const verdicts = useCarVerdicts(orgId, sale.draft.lines, several || payment === "CASH",
    payment === "CASH" && customer === "ready" ? sale.customerId : null, sale.draft.cashLines);

  const financed = payment === "INSTALLMENT" && !several;
  const vehicleId = sale.draft.lines[0]?.vehicleId ?? "";
  const companyReads = useMemo(
    (): RequestForQueries => orgId && financed ? { read: { query: api.finance.listCompanies, args: { orgId } } } : {},
    [orgId, financed],
  );
  const valuationReads = useMemo(
    (): RequestForQueries => orgId && financed && vehicleId
      ? { read: { query: api.finance.listValuations, args: { orgId, vehicleId: vehicleId as Id<"vehicles"> } } }
      : {},
    [orgId, financed, vehicleId],
  );
  const companyAnswer = useQueries(companyReads).read as FunctionReturnType<typeof api.finance.listCompanies> | Error | undefined;
  const valuationAnswer = useQueries(valuationReads).read as FunctionReturnType<typeof api.finance.listValuations> | Error | undefined;
  const companies = companyAnswer instanceof Error ? undefined : companyAnswer;
  const rows = valuationAnswer instanceof Error ? undefined : valuationAnswer;
  const financeFailed = companyAnswer instanceof Error || valuationAnswer instanceof Error;

  return useMemo(
    () => ({ types, verdicts, companies, valuations: rows && { vehicleId, rows }, financeFailed, customer }),
    [types, verdicts, companies, rows, vehicleId, financeFailed, customer]
  );
}
