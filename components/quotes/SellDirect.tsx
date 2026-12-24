"use client";
import { useMemo } from "react";
import { useQueries, useQuery, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton } from "@/components/page-kit/styles";
import { Step4QuoteSuccess } from "@/components/sales/wizard/steps/Step4QuoteSuccess";
import type { WizardData } from "@/components/sales/wizard/types";
import { BoardSkeleton } from "@/components/tasks/TaskBoard";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { titleOf, type OpenQuote } from "./quoteWords";

type Vehicle = FunctionReturnType<typeof api.vehicles.get>;
type Props = Readonly<{
  orgId: Id<"organizations">;
  quote: OpenQuote;
  customerId: Id<"customers">;
  vehicles: boolean;
  t: Wording["t"];
  onClose: () => void;
}>;

function idsIn(key: string): string[] {
  const out: string[] = [];
  for (const id of key.split(",")) if (id) out.push(id);
  return out;
}

function useCars(orgId: Id<"organizations">, ids: readonly Id<"vehicles">[]): Vehicle[] | undefined {
  const key = ids.join();
  const wanted = useMemo(() => idsIn(key), [key]);
  const queries = useMemo(
    (): RequestForQueries =>
      Object.fromEntries(
        wanted.map((vehicleId, index) => [`car${index}`, { query: api.vehicles.get, args: { orgId, vehicleId: vehicleId as Id<"vehicles"> } }]),
      ),
    [orgId, wanted],
  );
  const results: Record<string, Vehicle | Error | undefined> = useQueries(queries);
  const cars: Vehicle[] = [];
  for (let index = 0; index < ids.length; index++) {
    const car = results[`car${index}`];
    // To the boundary, which offers another try: a sale is not recorded beside a car that could not be read.
    if (car instanceof Error) throw car;
    if (car) cars.push(car);
  }
  return cars.length === ids.length ? cars : undefined;
}

function Ready({ orgId, quote: { quoteId }, customerId, vehicles, t, onClose }: Props) {
  const quote = useQuery(api.quotes.get, { orgId, quoteId });
  const customer = useQuery(api.customers.get, { orgId, customerId });
  const lines = quote ? (quote.vehicleItems ?? [{ vehicleId: quote.vehicleId, unitPrice: quote.vehiclePrice }]) : [];
  const cars = useCars(orgId, vehicles ? lines.map((line) => line.vehicleId) : []);
  if (!quote || !customer || !cars) return <BoardSkeleton label={t("QuoSellLoading")} />;
  return (
    <Step4QuoteSuccess
      paymentType="CASH"
      // The step passes it to the printed quote, which does not read it.
      wizardData={{} as WizardData}
      selectedCustomer={customer}
      quoteId={quoteId}
      selectedVehicle={cars[0]}
      selectedVehicles={cars.length > 1 ? cars.map((vehicle, index) => ({ vehicle, unitPrice: lines[index].unitPrice })) : undefined}
      selectedResult={{
        totalFinancedAmount: quote.vehiclePrice,
        recipientName: quote.recipientName || `${customer.firstName} ${customer.lastName}`,
      }}
      onClose={onClose}
    />
  );
}

/**
 * A sale recorded straight from its quote (several cars, or a car held for another dealer): the sales
 * wizard's own last step, opened for a quote that already exists.
 */
export function SellDirect(props: Props) {
  const { t, quote, onClose } = props;
  return (
    <PageFrame className="space-y-6">
      <PageHead
        name={t("QuoSellTitle")}
        title={<bdi>{titleOf(quote, t)}</bdi>}
        note={quote.vehicle && <bdi>{quote.customerName}</bdi>}
        action={
          <button type="button" onClick={onClose} className={outlineButton}>
            {t("QuoBackToQuotes")}
          </button>
        }
      />
      <LoadBoundary key={quote.quoteId} failed={t("QuoSellFailed")}>
        <Ready {...props} />
      </LoadBoundary>
    </PageFrame>
  );
}
