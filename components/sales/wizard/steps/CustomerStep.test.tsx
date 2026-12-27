/** Step 3 of the new sale: who it is for, and the name printed on it (SCRUM-1255). */
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Doc } from "@/convex/_generated/dataModel";
import { getDictionary, type TranslationKey } from "@/lib/i18n/dictionaries";
import { CUSTOMERS, saleServer } from "@/test-utils/saleWizardServer";

vi.mock("convex/react", async () => (await import("@/test-utils/saleWizardServer")).convexReact);
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: TranslationKey) => getDictionary("en")[key] ?? key, isRtl: false, locale: "en" }),
}));

import { CustomerStep } from "./CustomerStep";

const words = getDictionary("en");
const NOUR = CUSTOMERS[0] as unknown as Doc<"customers">;
const calls = { onSelect: vi.fn(), onRecipient: vi.fn(), onNext: vi.fn(), onBack: vi.fn() };
const show = (over: Partial<ComponentProps<typeof CustomerStep>> = {}) =>
  render(<CustomerStep customer={null} pending={false} unavailable={false} recipientName="" {...calls} {...over} />);
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const search = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });

beforeEach(() => saleServer.reset());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test("the server searches, and nobody is listed before something is written", () => {
  const asked: unknown[] = [];
  saleServer.answers["customers:search"] = (args) => { asked.push(args); return CUSTOMERS; };
  show();
  expect(screen.queryByRole("button", { name: /Nour/ })).toBeNull();
  search("  Nour ");
  expect(asked.at(-1)).toEqual({ orgId: "org_1", search: "Nour" });
  fireEvent.click(button(/Nour Saleh/));
  expect(calls.onSelect).toHaveBeenCalledExactlyOnceWith(CUSTOMERS[0]);
});

test("loading and nobody found are two different answers", () => {
  saleServer.answers["customers:search"] = () => undefined;
  show();
  search("x");
  expect(screen.getByRole("status").textContent).toBe(words.Loading);
  cleanup();
  saleServer.answers["customers:search"] = () => [];
  show();
  search("x");
  expect(screen.getByRole("status").textContent).toBe(words.NoCustomersFoundWizard);
});

test("without a customer Continue says so and stays", () => {
  show();
  fireEvent.click(button("Continue"));
  expect(screen.getByRole("alert").textContent).toBe("Choose the customer first.");
  expect(calls.onNext).not.toHaveBeenCalled();
});

test("the chosen customer can be changed, and the name on the quote written", () => {
  show({ customer: NOUR });
  const recipient = screen.getByLabelText<HTMLInputElement>(words.QuoteTo);
  expect(recipient.placeholder).toBe("Nour Saleh");
  fireEvent.change(recipient, { target: { value: "Saleh Trading" } });
  expect(calls.onRecipient).toHaveBeenCalledExactlyOnceWith("Saleh Trading");
  fireEvent.click(button("Continue"));
  expect(calls.onNext).toHaveBeenCalledOnce();
  fireEvent.click(button("Change: Nour Saleh"));
  expect(calls.onSelect).toHaveBeenCalledExactlyOnceWith(null);
});

test("while the customer is read nothing can be continued", () => {
  show({ pending: true });
  expect(button("Continue").disabled).toBe(true);
  expect(screen.queryByRole("searchbox")).toBeNull();
});

test("a new customer is written here, with one main button at a time", () => {
  show();
  fireEvent.click(button(words.CreateNewCustomerBtn));
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  expect(button(words.CreateAndSelectCustomer)).toBeTruthy();
});
