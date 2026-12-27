import { act, fireEvent, screen } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { vi } from "vitest";
import { dictionaries, type TranslationKey } from "../lib/i18n/dictionaries";

/**
 * What the tests of the ads settings page stand on (SCRUM-1171 S2): the real page and the real words,
 * with only the server replaced. A test file mocks `convex/react` with `convexReact`.
 */
export const { ar, en } = dictionaries;

/** Made up, and shaped like nothing Meta issues. */
export const PASTED = "not-a-real-token-0123456789";

type Pending = { accountId: string; name: string; currency: string };
type Account = Pending & {
  status: "healthy" | "lost" | "failed";
  reasonCode: string | null;
  metaAccountStatus: number | null;
  lastSpendSyncAt: number | null;
  lastLeadsSyncAt: number | null;
};
type Connection = {
  status: "healthy" | "lost" | "failed" | "disconnected";
  reasonCode: string | null;
  generation: number;
  connectedAt: number | null;
  lastCheckedAt: number | null;
  pendingAccounts: Pending[];
  accounts: Account[];
};
type Call = [name: string, args: Record<string, unknown>];

export const MAIN: Pending = { accountId: "1001", name: "حساب Example 1", currency: "JOD" };
export const SECOND: Pending = { accountId: "1002", name: "Example two", currency: "USD" };
export const OTHER: Pending = { accountId: "1003", name: "Another business", currency: "KWD" };

export const chosen = (account: Pending, change: Partial<Account> = {}): Account => ({
  ...account, status: "healthy", reasonCode: null, metaAccountStatus: 1, lastSpendSyncAt: null, lastLeadsSyncAt: null, ...change,
});

export const connection = (change: Partial<Connection> = {}): Connection => ({
  status: "healthy",
  reasonCode: null,
  generation: 4,
  connectedAt: Date.now(),
  lastCheckedAt: Date.now(),
  pendingAccounts: [MAIN, SECOND, OTHER],
  accounts: [chosen(MAIN), chosen(SECOND)],
  ...change,
});

export const OFF = connection({
  status: "disconnected", generation: 0, connectedAt: null, lastCheckedAt: null, pendingAccounts: [], accounts: [],
});

/** The server: what each read gives (undefined while it is on its way), what it was asked and sent. */
export const server = {
  locale: "en" as "ar" | "en",
  /** Whether the client's socket to the server is open. */
  online: true,
  /** The dealership the person is looking at. */
  orgId: "org-a",
  membership: undefined as { isSystemOwnerRole: boolean } | undefined,
  availability: true as boolean | Error | undefined,
  connection: undefined as Connection | Error | undefined,
  spend: undefined as unknown,
  adThreads: undefined as unknown,
  adFollowUp: undefined as unknown,
  campaignLeads: undefined as unknown,
  asked: [] as Call[],
  sent: [] as Call[],
  answer: async (): Promise<unknown> => null,
  /** Keeps the answer back until the function it returns is called with it. */
  hold() {
    let give: (answer: unknown) => void = () => {};
    server.answer = () => new Promise((resolve) => { give = resolve; });
    return (answer: unknown) => act(async () => give(answer));
  },
  reset() {
    server.locale = "en";
    server.online = true;
    server.orgId = "org-a";
    server.membership = { isSystemOwnerRole: true };
    server.availability = true;
    server.connection = connection();
    server.spend = undefined;
    server.adThreads = undefined;
    server.adFollowUp = undefined;
    server.campaignLeads = undefined;
    server.asked = [];
    server.sent = [];
    server.answer = async () => null;
  },
};

function read(reference: never, args: Record<string, unknown>) {
  const name = getFunctionName(reference);
  server.asked.push([name, args]);
  if (name === "ads/metaConnection:getAvailability") return server.availability;
  if (name === "ads/metaSpend:dashboardSpend") return server.spend;
  if (name === "ads/campaignLeadReads:recentAdConversations") return server.adThreads;
  if (name === "ads/campaignLeadReads:followUpQueue") return server.adFollowUp;
  if (name === "ads/campaignLeadReads:listCampaignLeads") return server.campaignLeads;
  return name === "memberships:getMyMembership" ? server.membership : server.connection;
}
const change = (reference: never) => (args: Record<string, unknown>) => {
  server.sent.push([getFunctionName(reference), args]);
  return server.answer();
};
export const convexReact = {
  useConvex: () => ({ connectionState: () => ({ isWebSocketConnected: server.online }) }),
  useQuery: (reference: never, args: Record<string, unknown>) => read(reference, args),
  useQueries: (asked: Record<string, { query: never; args: Record<string, unknown> }>) =>
    Object.fromEntries(Object.entries(asked).map(([key, { query, args }]) => [key, read(query, args)])),
  useMutation: change,
  useAction: change,
};
export const useLanguage = () => ({
  locale: server.locale,
  isRtl: server.locale === "ar",
  t: (key: string) => dictionaries[server.locale][key as TranslationKey] ?? key,
});

export const toast = { success: vi.fn(), error: vi.fn() };

export const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
export const heading = () => screen.getByRole("heading", { level: 1 }).textContent?.trim();
export const shown = (text: string) => screen.queryByText(text) !== null;

export const tokenField = () => screen.getByLabelText<HTMLInputElement>(en.SetAdsPaste);
export function paste(token = PASTED) {
  fireEvent.change(tokenField(), { target: { value: token } });
}
/** Presses a button, and lets the server's answer and everything the page does with it finish. */
export const finish = (name: string) =>
  act(async () => {
    press(name);
    await new Promise((done) => setTimeout(done));
  });
