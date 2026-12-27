/**
 * SCRUM-1207: the market requests page. Real page, dialogs and English words; only the server is
 * replaced. Protected here: what reaches the server and how often, that a colleague's answer is not
 * answered over, and that a list nobody read whole is never shown as whole.
 */
import { afterEach, beforeEach, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { MarketplaceRequestsClient } from "@/app/(dashboard)/[orgId]/marketplace/requests/client";
import { dictionaries } from "@/lib/i18n/dictionaries";

const REQUESTS = "marketplaceResponses:listForOrg";
const TRADES = "marketplaceTradeIns:listForOrg";
const CARS = "vehicles:list";
const PROFILE = "marketplaceDealers:getMyProfile";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  asked: new Set<string>(),
  report: vi.fn(),
  sent: [] as [string, Record<string, unknown>][],
  answer: (): Promise<unknown> => Promise.resolve(null),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never) => {
    const name = getFunctionName(ref);
    server.asked.add(name);
    return server.rows[name];
  };
  return {
    useQuery: (ref: never, args: unknown) => (args === "skip" ? undefined : read(ref)),
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, read(query)])),
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("@/components/ui/sonner", () => ({ toast: { success: () => {}, error: () => {} } }));
vi.mock("@/components/layout/OptionalWidgetBoundary", () => ({ reportWidgetError: server.report }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const words = dictionaries.en;
const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;
const request = (more: object = {}) => ({
  requestId: "r1", status: "MATCHED", buyerFirstName: "Basel", buyerCity: "Amman", make: "Kia", model: "Sorento",
  paymentType: "CASH", buyerTimeframe: "ASAP", buyerIntent: "HOT", matchedAt: NOW - 2 * DAY, latestResponse: null, ...more,
});
const tradeIn = (more: object = {}) => ({
  _id: "t1", orgId: "org-a", status: "PENDING", buyerFirstName: "Sanad", buyerPhone: "+962790000000", currentMake: "Hyundai",
  currentModel: "Accent", currentYear: 2016, currentMileage: 120000, condition: "GOOD", createdAt: NOW - DAY, ...more,
});
const car = (more: object = {}) => ({ _id: "v1", year: 2019, make: "Kia", model: "Sorento", ...more });
const cars = (...page: object[]) => { server.rows[CARS] = { page, isDone: true, continueCursor: "" }; };
const may = (...permissions: string[]) => {
  server.rows["memberships:getMyMembership"] = { permissions: ["marketplace:respond", ...permissions], isSystemOwnerRole: false };
};
const said = (kind: string) => ({ kind, createdAt: NOW });

beforeEach(() => {
  server.asked.clear();
  server.report.mockClear();
  server.sent = [];
  server.answer = () => Promise.resolve(null);
  server.rows = { [REQUESTS]: [request()], [TRADES]: [], "orgSettings:get": null };
  cars(car());
  may("view:vehicles");
});
afterEach(cleanup);

const open = () => render(<MarketplaceRequestsClient />);
const dialog = () => within(screen.getByRole("dialog"));
const press = (where: { getByRole: typeof screen.getByRole }, name: string) => fireEvent.click(where.getByRole("button", { name }));
const field = (label: string) => dialog().getByLabelText<HTMLInputElement>((text) => text.startsWith(label));
const write = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const choose = (kind: string) => fireEvent.click(dialog().getByRole("radio", { name: kind }));
const reply = () => press(screen, "Reply to Basel");
const offer = () => press(screen, "Make Sanad an offer");
const review = () => press(dialog(), words.SoukReview);
const send = async () => {
  review();
  await settle();
  expect(server.sent).toEqual([]);
  press(dialog(), words.SoukSend);
};
const settle = () => act(async () => {});
const closes = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const onlySanad = () => { server.rows[REQUESTS] = []; server.rows[TRADES] = [tradeIn()]; };

export { REQUESTS, TRADES, CARS, PROFILE, server, words, NOW, DAY, request, tradeIn, car, cars, may, said, open, dialog, press, field, write, choose, reply, offer, review, send, settle, closes, onlySanad };
