import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { carName, counted, type Wording } from "@/components/dashboard/showroom/wording";
import { formatDealNumber, parseDealNumberQuery } from "@/lib/dealNumber";
import { interpolate } from "@/lib/i18n/interpolate";
import type { MoneyLocale } from "@/lib/moneyDisplay";
import { PERMISSIONS } from "@/lib/permissions";
import { realVin } from "@/lib/realVin";

/** What the search window may offer, what it asks for, and what each result says. */

export type Found = FunctionReturnType<typeof api.search.globalSearch>;
export type FoundCar = Found["vehicles"][number];

/**
 * The server gives no more than five of each. It also stops early, among the names it compares and
 * among a customer's leads, and does not say when it did: fewer than five may not be all either.
 */
const MOST_OF_A_KIND = 5;
/** Below this the server looks at deal numbers only. */
const SHORTEST_NAME = 2;
/** The deal number shown as an example. */
const EXAMPLE_DEAL = 12;

/** The kinds this person may find: the same rules as `convex/search.ts`, which enforces them. */
export type SearchAccess = Readonly<{ cars: boolean; customers: boolean; leads: boolean; deals: boolean }>;

export function searchAccess(isOwner: boolean, permissions: readonly string[]): SearchAccess {
  const may = (permission: string) => isOwner || permissions.includes(permission);
  const customers = may(PERMISSIONS.VIEW_CUSTOMERS);
  return {
    cars: may(PERMISSIONS.VIEW_VEHICLES),
    customers,
    // A lead is found through its customer.
    leads: customers && may(PERMISSIONS.VIEW_LEADS),
    deals: may(PERMISSIONS.VIEW_SALES),
  };
}

export const findsAnything = ({ cars, customers, deals }: SearchAccess) => cars || customers || deals;

/** Which kinds the server looks through for these words. None means that it is not worth asking. */
export function lookedThrough(words: string, access: SearchAccess): SearchAccess {
  const name = words.length >= SHORTEST_NAME;
  return {
    cars: name && access.cars,
    customers: name && access.customers,
    leads: name && access.leads,
    deals: access.deals && parseDealNumberQuery(words) !== null,
  };
}

/** A stored name or number keeps its own direction inside a sentence of the other language. */
export const isolated = (text: string) => `\u2068${text}\u2069`;

const listed = (locale: MoneyLocale, type: "conjunction" | "disjunction", parts: readonly string[]) =>
  new Intl.ListFormat(locale, { type }).format(parts);

/** "Search for a car or a deal": only what this person may find, and no kind until that is known. */
export function searchLabel({ t, locale }: Wording, access: SearchAccess | null): string {
  if (!access) return t("FindButton");
  const things = [
    ...(access.cars ? [t("FindNounCar")] : []),
    ...(access.customers ? [t("FindNounCustomer")] : []),
    ...(access.deals ? [t("FindNounDeal")] : []),
  ];
  return interpolate(t("FindButtonFor"), { things: listed(locale, "disjunction", things) });
}

export function typeHere({ t }: Wording, access: SearchAccess | null): string {
  if (!access || access.cars || (access.customers && access.deals)) return t("FindTypeAny");
  return t(access.customers ? "FindTypeName" : "FindTypeNumber");
}

/** What is still missing before these words can be searched for. */
export function tooLittle({ t }: Wording, access: SearchAccess): string {
  if (access.cars || access.customers) return t("FindTwoLetters");
  return interpolate(t("FindNumberOnly"), { example: isolated(formatDealNumber(EXAMPLE_DEAL) ?? "") });
}

/** "We only looked at the car's make and the start of the VIN, so it may still be in the system." */
export function whereWeLooked({ t, locale }: Wording, looked: SearchAccess): string {
  const things = [
    ...(looked.cars ? [t("FindFieldMake"), t("FindFieldVin")] : []),
    ...(looked.customers ? [t("FindFieldName")] : []),
    ...(looked.deals ? [t("FindFieldDeal")] : []),
  ];
  return interpolate(t("FindLookedAt"), { things: listed(locale, "conjunction", things) });
}

/** The word for a stored status. A status that has no word yet is unknown, never its code. */
function statusWord({ t }: Wording, key: string): string {
  const word = t(key);
  return word === key ? t("Unknown") : word;
}

export type Row = Readonly<{
  id: string;
  href: string;
  name: string;
  /** One line of facts, in words. */
  facts: string;
  /** The car, for its picture. */
  car?: FoundCar;
}>;
export type GroupKind = "deals" | "cars" | "customers" | "leads";
export type Group = Readonly<{
  kind: GroupKind;
  title: string;
  rows: readonly Row[];
  /** Present when these may not be all: the page that holds the whole list. */
  all?: Readonly<{ href: string; label: string }>;
}>;

const factLine = (facts: readonly (string | null | undefined | false)[]) => facts.filter(Boolean).join(" · ");

/** The results as rows, without any kind the person may not see any more. */
export function groupsOf(said: Wording, orgId: string, found: Found, access: SearchAccess): Group[] {
  const { t } = said;
  const to = (path: string) => `/${orgId}/${path}`;
  const all = (rows: readonly Row[], path: string, label: string) =>
    rows.length >= MOST_OF_A_KIND ? { all: { href: to(path), label } } : {};

  const deals = found.deals.map((deal): Row => ({
    id: deal.id,
    href: to(deal.kind === "application" ? `applications/${deal.id}/deal` : `sales/${deal.id}/deal`),
    name: formatDealNumber(deal.dealNumber) ?? "",
    facts: t(deal.kind === "application" ? "FindDealFinanced" : "FindDealCash"),
  }));
  const cars = found.vehicles.map((car): Row => {
    const vin = realVin(car.vin);
    return {
      id: car.id,
      href: to(`vehicles/${car.id}`),
      name: carName(car, t, "full"),
      facts: factLine([statusWord(said, `LotState_${car.status}`), vin && interpolate(t("LotVin"), { vin: isolated(vin) })]),
      car,
    };
  });
  const customers = found.customers.map((customer): Row => ({
    id: customer.id,
    href: to(`customers?highlightId=${customer.id}`),
    name: `${customer.firstName ?? ""} ${customer.lastName ?? ""}`.trim() || t("UnknownCustomer"),
    facts: factLine([customer.phone && isolated(customer.phone), customer.email && isolated(customer.email)]),
  }));
  const leads = found.leads.map((lead): Row => ({
    id: lead.id,
    href: to(`leads/${lead.id}`),
    name: lead.customerName || t("UnknownCustomer"),
    facts: statusWord(said, `ProspectStage_${lead.stage}`),
  }));

  const groups: Group[] = [
    ...(access.deals ? [{ kind: "deals", title: t("FindDeals"), rows: deals } as const] : []),
    ...(access.cars
      ? [{ kind: "cars", title: t("FindCars"), rows: cars, ...all(cars, "vehicles", t("FindAllCars")) } as const]
      : []),
    ...(access.customers
      ? [{ kind: "customers", title: t("FindCustomers"), rows: customers, ...all(customers, "customers", t("FindAllCustomers")) } as const]
      : []),
    ...(access.leads
      ? [{ kind: "leads", title: t("FindLeads"), rows: leads, ...all(leads, "leads", t("FindAllLeads")) } as const]
      : []),
  ];
  return groups.filter(({ rows }) => rows.length > 0);
}

/** "7 results for “Kia”", which is also what a screen reader hears. */
export function howMany(said: Wording, words: string, groups: readonly Group[], looked: SearchAccess): string {
  const count = groups.reduce((sum, { rows }) => sum + rows.length, 0);
  if (count === 0) return interpolate(said.t("FindNone"), { words: isolated(words) });
  const line = counted(said, "FindCount", count, { words: isolated(words) });
  // Only a deal's number is looked up exactly.
  return looked.cars || looked.customers ? interpolate(said.t("FindCountMore"), { found: line }) : line;
}
