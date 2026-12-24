import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { CustomerPage } from "@/components/customers/page/CustomerPage";
import type { CustomerFacts, CustomerRelations, Guarantor } from "@/components/customers/page/useCustomerReads";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { customer, forget, id, ORG, owes, server } from "./customersServer";

export const GET = "customers:get";
export const FACTS = "customerFacts:forCustomer";
export const RELATIONS = "customers:getRelations";
export const GUARANTORS = "guarantors:listByCustomer";
export const AT = Date.UTC(2026, 11, 22, 7);
export const DAY = 86_400_000;

type Sale = CustomerRelations["sales"][number];
type Quote = CustomerRelations["quotes"][number];
type Lead = CustomerRelations["leads"][number];
type Task = CustomerRelations["tasks"][number];
export type Deposit = CustomerRelations["deposits"][number];
type Deals = NonNullable<CustomerFacts["deals"]>;
type Debt = NonNullable<CustomerFacts["owed"]>["items"][number];

export const relations = (more: Partial<CustomerRelations> = {}): CustomerRelations => ({
  sales: [], leads: [], tasks: [], quotes: [], deposits: [], depositsTruncated: false, ...more,
});
export const deposit = (more: Partial<Deposit> = {}): Deposit =>
  ({ _id: "dep-1" as Id<"deposits">, _creationTime: AT, orgId: ORG, customerId: id("Aida"), status: "HELD", amount: 100, amountMinor: 100_000, currency: "JOD", createdAt: AT - DAY, ...more }) as Deposit;
export const sale = (more: Partial<Sale> = {}): Sale =>
  ({ _id: "sale-1", _creationTime: AT, orgId: ORG, status: "COMPLETED", salePrice: 14_250, saleDate: AT - 3 * DAY, vehicleDesc: "2020 Sold Car", salespersonName: "Dana Seller", ...more }) as Sale;
export const quote = (more: Partial<Quote> = {}): Quote =>
  ({ _id: "quote-1", _creationTime: AT, orgId: ORG, status: "DRAFT", mode: "CASH", vehiclePrice: 12_500, vehicleDesc: "Kia Sportage", companyName: "", createdByUserName: "Dana Seller", createdAt: AT - 2 * DAY, ...more }) as Quote;
export const lead = (more: Partial<Lead> = {}): Lead =>
  ({ _id: "lead-1", _creationTime: AT - 5 * DAY, orgId: ORG, stage: "NEW", source: "Walk-in", vehicleDesc: "2019 Asked Car", assignedUserName: "Omar Keeper", assignedUserId: "u1", ...more }) as Lead;
export const task = (more: Partial<Task> = {}): Task =>
  ({ _id: "task-1", _creationTime: AT - 4 * DAY, orgId: ORG, title: "Call them back", status: "PENDING", dueDate: AT + DAY, assignedUserName: "Omar Keeper", ...more }) as Task;
export const guarantor = (more: Partial<Guarantor> = {}): Guarantor =>
  ({ _id: "guar-1", _creationTime: AT, orgId: ORG, customerId: id("Aida"), firstName: "Hani", lastName: "Backer", nationalId: "0000000007", phone: "0790000077", relationship: "Brother", income: 800, ...more }) as Guarantor;
export const debt = (more: Partial<Debt> = {}): Debt => ({ source: "COLLECTIONS", receivableId: "rec-1" as Id<"receivables">, title: "Instalment", dueDate: AT - DAY, outstandingAmount: 120, late: true, vehicle: null, ...more });
export const deal = (more: Partial<Deals["rows"][number]> = {}): Deals["rows"][number] =>
  ({ kind: "SALE", id: "sale-9", status: "ACTIVE", open: true, vehicle: "2022 Open Car", moreVehicles: 0, dealNumber: 41, ...more }) as Deals["rows"][number];
export const facts = ({ owed = {}, deals = {} }: { owed?: Partial<NonNullable<CustomerFacts["owed"]>>; deals?: Partial<Deals> } = {}): CustomerFacts => ({
  currency: "JOD",
  owed: { ...owes(0), items: [], ...owed },
  deals: { rows: [], complete: true, ...deals },
});

/** One customer with nothing that needs doing. */
export function usualCustomer() {
  Object.assign(server.answers, {
    "orgSettings:get": () => (server.permissions.includes("view:settings") ? { currency: "JOD", timezone: "Asia/Amman" } : null),
    [GET]: () => customer("Aida", { createdAt: AT - 400 * DAY }),
    [FACTS]: () => facts(),
    [RELATIONS]: () => relations(),
    [GUARANTORS]: () => [],
  });
}

/** The page of one customer inside its guard, over the server of `customersServer`. */
export function openCustomer(link = "Aida") {
  const page = (to: string) => (
    <OrgProvider>
      <LanguageProvider>
        <RoleGuard permissions={["view:customers"]}>
          <CustomerPage linkValue={to} />
        </RoleGuard>
      </LanguageProvider>
    </OrgProvider>
  );
  const view = render(page(link));
  let shown = link;
  return {
    ...view,
    /** The server says something else now, and the page hears it. */
    changed: (change: () => void) =>
      act(() => {
        change();
        forget();
        view.rerender(page(shown));
      }),
    /** Another customer's address. */
    goTo: (to: string) => {
      shown = to;
      view.rerender(page(to));
    },
  };
}

/** What the page says, without the marks that keep a number or a name in its own direction, and with plain spaces. */
const plain = (element: Element | null) => (element?.textContent ?? "").replace(/[\u2066-\u2069]/g, "").replace(/\s/g, " ");
export const text = () => plain(document.body);
export const textOf = plain;
/** The panel at the top, or nothing while it waits for an answer. */
export const now = () => plain(document.getElementById("customer-now")?.closest("section") ?? null);
export const figures = () => plain(screen.getByRole("region", { name: "In short" }));

const rowNamed = (title: string) =>
  [...document.querySelectorAll("details")].find((one) => one.querySelector("summary > span > span")?.textContent === title);
export const hasRow = (title: string) => rowNamed(title) !== undefined;
export const summaryOf = (title: string) => plain(rowNamed(title)?.querySelector("summary") ?? null);
/** Opens one of the closed rows and returns it. */
export function openRow(title: string): HTMLElement {
  const row = rowNamed(title);
  if (!row) throw new Error(`No row ${title}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return row;
}
export const pressIn = (place: HTMLElement, name: string | RegExp) => fireEvent.click(within(place).getByRole("button", { name }));
export const linkTo = (name: string | RegExp, place: HTMLElement = document.body) => within(place).queryByRole("link", { name })?.getAttribute("href");
