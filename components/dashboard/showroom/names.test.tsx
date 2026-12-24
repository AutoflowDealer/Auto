import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { Attention, type AttentionProps } from "./Attention";

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", t: (key: keyof typeof dictionaries.en) => dictionaries.en[key] ?? key }),
}));
afterEach(cleanup);

const off = { state: "off" } as const;
const deal = (id: string, facts: object = {}) => ({
  applicationId: id, saleId: null, dealNumber: 1, vehicle: { make: "شانجان", model: "إي ستار", year: 2025 },
  companyName: "شركة التمويل الاسلاميه ", companyLabelKey: null, since: 0, ...facts,
});
function show(payouts: object[], deliveries: object[]) {
  const data = { payouts: { items: payouts, complete: true }, deliveries: { items: deliveries, complete: true } };
  const props = {
    orgId: "org", timeZone: "UTC", now: 0, payments: off, leads: off, stock: off, waiting: { state: "ready", data },
    canConfirmPayout: true, canDeliver: true, canAssignLeads: true,
    renderPrice: (_id: string, separator: string) => <>{separator}<bdi>11,900 JOD</bdi></>,
    formatMoney: String,
  } as unknown as AttentionProps;
  const { container } = render(<Attention {...props} />);
  return [...container.querySelectorAll("p bdi")].map((name) => name.textContent);
}

test("a stored name is isolated without its stray spaces, so the space before its amount survives", () => {
  expect(show([deal("a"), deal("b")], [])).toEqual([
    "شركة التمويل الاسلاميه", "11,900 JOD", "شركة التمويل الاسلاميه", "11,900 JOD",
  ]);
  expect(screen.getAllByText("11,900 JOD")[0].parentElement?.textContent).toContain("الاسلاميه 11,900 JOD");
});

test("names inside a sentence are isolated from the words around them", () => {
  const person = { salespersonName: "سامي حداد ", handedOver: false };
  expect(show([], [deal("a", person)])).toEqual(["شانجان إي ستار", "سامي حداد", "11,900 JOD"]);
  expect(screen.getAllByRole("listitem")[0].textContent).toContain("شانجان إي ستار is ready for deliveryWith سامي حداد since");
  cleanup();
  expect(show([], [deal("a", person), deal("b", person)])).toEqual(["شانجان إي ستار", "سامي حداد", "11,900 JOD"]);
});
