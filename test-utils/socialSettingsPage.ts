/**
 * The fake server, address and language behind the "Instagram and Facebook" settings page, with what is
 * stored on it and the presses a test makes. Used by components/settings/social/SocialSettings.test.tsx.
 */
import { afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
// Relative: convex/tsconfig.json also checks this folder, and it does not know "@/".
import { PLANS } from "../convex/utils/subscriptionFeatures";
import { dictionaries } from "../lib/i18n/dictionaries";

export const server = {
  rows: {} as Record<string, unknown>,
  read: [] as string[],
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
  address: "",
  replaced: [] as string[],
  language: "en" as "en" | "ar",
};

function readRow(ref: never, args?: unknown) {
  if (args === "skip") return undefined;
  server.read.push(getFunctionName(ref));
  return server.rows[getFunctionName(ref)];
}
const call = (ref: never) => (args: Record<string, unknown>) => {
  server.sent.push([getFunctionName(ref), args]);
  return server.answer();
};
export const convexReact = {
  useQuery: (ref: never, args?: unknown) => {
    const row = readRow(ref, args);
    if (row instanceof Error) throw row;
    return row;
  },
  useQueries: (queries: Record<string, { query: never }>) =>
    Object.fromEntries(Object.entries(queries).map(([key, { query }]) => [key, readRow(query)])),
  useMutation: call,
  useAction: call,
};
export const nextNavigation = {
  usePathname: () => "/org-a/settings/integrations",
  useSearchParams: () => new URLSearchParams(server.address),
  useRouter: () => ({ replace: (href: string) => server.replaced.push(href) }),
};
export const languageProvider = {
  useLanguage: () => ({
    locale: server.language,
    isRtl: server.language === "ar",
    t: (key: string) => (dictionaries[server.language] as Record<string, string>)[key] ?? key,
  }),
};

export const INSTAGRAM = "socialIntegrations:getConnectionStatus";
export const FACEBOOK = "facebookIntegrations:getConnectionStatus";
export const SMART = "smartReply:setSmartReplyConfig";

const shared = {
  smartReplyFinancingMode: "calculated",
  smartReplyDefaultDownPaymentPercent: 25,
  smartReplyDefaultFinanceCompanyId: "fc1",
  smartReplyVisibility: "dm",
  smartReplyCustomTemplatesAr: undefined as string | undefined,
  smartReplyCustomTemplatesEn: JSON.stringify({ greeting: "Hello from us", priceAvailable: "It is {price}" }),
};
export const instagram = {
  ...shared,
  instagramConnected: true,
  instagramPageName: "example.motors",
  socialAutoPostEnabled: false,
  instagramAutoReplyForDmsEnabled: true,
  instagramAutoReplyForCommentsEnabled: false,
  instagramAutoReplyMessages: ["Thanks, we will call you"],
  instagramAutoReplyMobileReceivedMessage: "We have your number",
  instagramLeadFromCommentsEnabled: true,
  instagramLeadFromDmsEnabled: true,
  instagramLeadFromDmsRequiresMobile: false,
  instagramSmartReplyForDmsEnabled: false,
  instagramSmartReplyForCommentsEnabled: true,
};
export const facebook = {
  ...shared,
  facebookConnected: true,
  facebookPageName: "Example Motors",
  facebookAvailablePages: [] as { id: string; name: string }[],
  facebookAutoReplyForDmsEnabled: false,
  facebookAutoReplyForCommentsEnabled: false,
  facebookAutoReplyMessages: [] as string[],
  facebookAutoReplyMobileReceivedMessage: undefined,
  facebookLeadFromCommentsEnabled: true,
  facebookLeadFromDmsEnabled: true,
  facebookLeadFromDmsRequiresMobile: true,
  facebookSmartReplyForDmsEnabled: true,
  facebookSmartReplyForCommentsEnabled: false,
};
export const company = {
  _id: "fc1", name: "First Finance", isActive: true, profitRate: 6, maxTermMonths: 60, gracePeriodMonths: 0, adminFees: 100,
};
export const other = { ...company, _id: "fc2", name: "Second Finance" };
/** The smart group as it is stored above. */
export const smartStored = {
  orgId: "org-a",
  instagramEnabled: true,
  facebookEnabled: true,
  instagramEnabledForDms: false,
  instagramEnabledForComments: true,
  facebookEnabledForDms: true,
  facebookEnabledForComments: false,
  financingMode: "calculated",
  defaultDownPaymentPercent: 25,
  defaultFinanceCompanyId: "fc1",
  visibility: "dm",
};

export function plan(id: keyof typeof PLANS) {
  server.rows["subscriptions:getMySubscription"] = { plan: id, status: "active", planDetails: PLANS[id], currentPeriodEnd: null };
}

/** Each test starts from what is stored above, and leaves nothing behind. */
export function freshServerForEachTest() {
  beforeEach(() => {
    // A refusal is shown in the language kept there.
    vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
    Object.assign(server, { read: [], sent: [], replaced: [], address: "", language: "en", answer: async () => null });
    server.rows = {
      [INSTAGRAM]: instagram,
      [FACEBOOK]: facebook,
      "finance:listCompanies": [company, other],
      "orgSettings:get": {
        dealershipName: "Example Motors", dealershipAddress: "Amman", currencySymbol: "JOD", generatedLeadAutoAssignmentEnabled: false,
      },
    };
    plan("professional");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
}

export const account = (name: string) => within(screen.getByRole("region", { name }));
export const dialog = () => within(screen.getByRole("dialog"));
type Where = Pick<typeof screen, "getByRole">;
export const press = (where: Where, name: string) => fireEvent.click(where.getByRole("button", { name }));
export const flip = (where: Where, name: string) => fireEvent.click(where.getByRole("switch", { name }));
export const isOn = (where: Where, name: string) => where.getByRole("switch", { name }).getAttribute("aria-checked");
export const write = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
/** jsdom does not tell a closed row that it was opened. */
export function open(title: string) {
  const row = screen.getByText(title, { selector: "summary *" }).closest("details");
  if (!row) throw new Error(`no row called ${title}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return within(row);
}
export const text = (question: string, language: "In Arabic" | "In English") =>
  within(screen.getByRole("group", { name: question })).getByLabelText<HTMLTextAreaElement>(language);
/** An answer that waits until the test lets it through. */
export function held() {
  let finish = () => {};
  server.answer = () => new Promise<null>((done) => { finish = () => done(null); });
  return () => act(async () => finish());
}
