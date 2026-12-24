import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { useAsOf } from "@/components/customers/customerReads";
import type { Customer, CustomerId } from "@/components/customers/customerView";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import type { Read } from "@/components/vehicles/list/useLotReads";
import type { PartRead } from "@/components/vehicles/page/useCarReads";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { PageAccess } from "./customerPageView";

type OrgId = Id<"organizations">;

export type CustomerFacts = FunctionReturnType<typeof api.customerFacts.forCustomer>;
export type CustomerRelations = FunctionReturnType<typeof api.customers.getRelations>;
export type Guarantor = FunctionReturnType<typeof api.guarantors.listByCustomer>[number];

/** What the server says about a removed customer and one of another dealership, and about an address that is no id at all. */
const isNotHere = (error: Error) =>
  error instanceof ConvexError
    ? error.data === "Customer not found in this organization."
    : error.message.includes("ArgumentValidationError");

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;
function useLetGo<Name extends string>() {
  const [letGo, setLetGo] = useState<Name | null>(null);
  useEffect(() => {
    if (letGo === null) return;
    const timer = setTimeout(() => setLetGo(null), LET_GO_MS);
    return () => clearTimeout(timer);
  }, [letGo]);
  return [letGo, setLetGo] as const;
}

function useReport(name: string, failure: string | null) {
  useEffect(() => {
    if (failure !== null) reportWidgetError(name, new Error(failure));
  }, [name, failure]);
}

/**
 * The customer the address names. `useQueries` hands a failure back as a value, where `useQuery` would throw it, so a
 * customer who is not here and a read that failed can be told apart.
 */
export function useCustomerRead(orgId: OrgId, linkValue: string): Read<Customer> | { state: "gone" } {
  const [letGo, setLetGo] = useLetGo<"customer">();
  const queries = useMemo(
    (): RequestForQueries => (letGo ? {} : { customer: { query: api.customers.get, args: { orgId, customerId: linkValue } } }),
    [orgId, linkValue, letGo],
  );
  const answer: Customer | null | Error | undefined = useQueries(queries).customer;
  const gone = answer === null || (answer instanceof Error && isNotHere(answer));
  useReport("customer-page", answer instanceof Error && !gone ? answer.message : null);
  if (gone) return { state: "gone" };
  if (answer instanceof Error) return { state: "failed", retry: () => setLetGo("customer") };
  return answer ? { state: "ready", data: answer } : { state: "loading" };
}

type PartName = "facts" | "relations" | "guarantors";
export type CustomerParts = Readonly<{
  /** What they owe and their deals, each only for who may see it. */
  facts: PartRead<CustomerFacts>;
  relations: Read<CustomerRelations>;
  guarantors: Read<Guarantor[]>;
}>;

/** No place on earth is further ahead of UTC than this. */
const FURTHEST_AHEAD_MS = 14 * 3_600_000;
/**
 * Whether a debt that was not late may be late by now, wherever the dealership is. Its own day is not known to
 * someone who may not read the settings, so the debt counts once its due day can be over anywhere.
 */
const mayHaveTurnedLate = (facts: CustomerFacts, asOf: number) =>
  facts.owed?.items.some((debt) => !debt.late && debt.dueDate < asOf + FURTHEST_AHEAD_MS) ?? false;

/** What belongs to the customer. One that fails says so in its own place, and the rest of the page stands. */
export function useCustomerParts(orgId: OrgId, customerId: CustomerId, may: Pick<PageAccess, "money" | "deals">): CustomerParts {
  const [letGo, setLetGo] = useLetGo<PartName>();
  const moment = useAsOf();
  const asOf = moment?.at;
  const mayFacts = may.money || may.deals;
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(mayFacts && asOf !== undefined && letGo !== "facts"
        ? { facts: { query: api.customerFacts.forCustomer, args: { orgId, customerId, asOf } } }
        : {}),
      ...(letGo !== "relations" ? { relations: { query: api.customers.getRelations, args: { orgId, customerId } } } : {}),
      ...(letGo !== "guarantors" ? { guarantors: { query: api.guarantors.listByCustomer, args: { orgId, customerId } } } : {}),
    }),
    [orgId, customerId, asOf, mayFacts, letGo],
  );
  const answers = useQueries(queries);
  const facts: CustomerFacts | Error | undefined = answers.facts;
  const relations: CustomerRelations | Error | undefined = answers.relations;
  const guarantors: Guarantor[] | Error | undefined = answers.guarantors;
  const failed = [facts, relations, guarantors].find((answer): answer is Error => answer instanceof Error);
  useReport("customer-page-parts", failed ? failed.message : null);
  const readOf = useCallback(
    <T,>(name: PartName, answer: T | Error | undefined): Read<T> => {
      if (answer instanceof Error) return { state: "failed", retry: () => setLetGo(name) };
      return answer === undefined ? { state: "loading" } : { state: "ready", data: answer };
    },
    [setLetGo],
  );
  // An answer stays in view while it is asked again on the same day. "Late" is about a day, so yesterday's does not.
  const [kept, setKept] = useState<{ day: string; facts: CustomerFacts } | null>(null);
  const day = moment?.day ?? "";
  if (facts && !(facts instanceof Error) && (kept?.facts !== facts || kept.day !== day)) setKept({ day, facts });
  const stillTrue = kept?.day === day && asOf !== undefined && !mayHaveTurnedLate(kept.facts, asOf);
  const shown = facts ?? (stillTrue ? kept.facts : undefined);
  // A permission can be taken away while the page is open, before the server's next answer leaves that half out.
  const allowed = useMemo(
    () => (!shown || shown instanceof Error ? shown : { currency: shown.currency, owed: may.money ? shown.owed : undefined, deals: may.deals ? shown.deals : undefined }),
    [shown, may.money, may.deals],
  );
  return {
    facts: mayFacts ? readOf("facts", allowed) : { state: "refused" },
    relations: readOf("relations", relations),
    guarantors: readOf("guarantors", guarantors),
  };
}
