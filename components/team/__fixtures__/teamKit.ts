/**
 * The Team pages with only the server replaced (SCRUM-1207). `server.rows` holds what each function
 * answers: an Error is a refused read, a missing one is still loading. `change` answers anew under an
 * open page, as a live query does.
 */
import { useCallback, useSyncExternalStore } from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { expect } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";

type Args = Record<string, unknown>;

const listeners = new Set<() => void>();
let version = 0;
export const server = {
  rows: {} as Record<string, unknown>,
  /** Whether the last page of the list was read. */
  whole: true,
  moreAsked: 0,
  /** Every query that was started, by name. */
  asked: new Set<string>(),
  /** Every change that was sent. */
  sent: [] as [string, Args][],
  answers: {} as Record<string, (args: Args) => Promise<unknown>>,
  said: [] as string[],
  went: [] as string[],
  search: "",
  locale: "en" as "en" | "ar",
};

function useRows(name: string): unknown {
  server.asked.add(name);
  useSyncExternalStore(
    useCallback((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }, []),
    () => version,
  );
  return server.rows[name];
}
export const change = (rows: Record<string, unknown>) =>
  act(async () => {
    Object.assign(server.rows, rows);
    version += 1;
    listeners.forEach((listener) => listener());
  });

const senders = new Map<string, (args: Args) => Promise<unknown>>();
/** One function for as long as the test runs, as the real hooks give. */
function sender(ref: never) {
  const name = getFunctionName(ref);
  const known = senders.get(name);
  if (known) return known;
  const send = (args: Args) => {
    server.sent.push([name, args]);
    return server.answers[name]?.(args) ?? Promise.resolve(null);
  };
  senders.set(name, send);
  return send;
}

export const convexReact = {
  useQuery: (ref: never, args: unknown) => {
    const rows = useRows(getFunctionName(ref));
    if (args === "skip") return undefined;
    if (rows instanceof Error) throw rows;
    return rows;
  },
  // Hands a failure back as a value, as the real one does.
  useQueries: (asked: Record<string, { query: never }>) => {
    useRows("nothing");
    return Object.fromEntries(
      Object.entries(asked).map(([key, { query }]) => {
        const name = getFunctionName(query);
        server.asked.add(name);
        return [key, server.rows[name]];
      }),
    );
  },
  usePaginatedQuery: (ref: never) => {
    const rows = useRows(getFunctionName(ref));
    const loadMore = useCallback(() => {
      server.moreAsked += 1;
    }, []);
    if (rows instanceof Error) throw rows;
    if (rows === undefined) return { results: [], status: "LoadingFirstPage", loadMore };
    return { results: rows, status: server.whole ? "Exhausted" : "CanLoadMore", loadMore };
  },
  useMutation: sender,
  useAction: sender,
};
export const navigation = {
  usePathname: () => "/org-a/team",
  useSearchParams: () => new URLSearchParams(server.search),
  useRouter: () => ({ push: (href: string) => server.went.push(href) }),
};
export const language = {
  useLanguage: () => {
    const { locale } = server;
    return { locale, isRtl: locale === "ar", t: (key: string) => (dictionaries[locale] as Record<string, string>)[key] ?? key };
  },
};
export const org = { useOrg: () => ({ activeOrgId: "org-a" }) };
export const sonner = { toast: { success: (text: string) => server.said.push(text), error: (text: string) => server.said.push(text) } };

/** A refusal in the server's own words, as `throw new ConvexError(...)` reaches the page. */
export const refuses = (data: string | { code: string; message: string }) => () => Promise.reject(new ConvexError(data));
export const SERVER_SAYS_NO = { code: "FORBIDDEN", message: "Forbidden: raw server words" };

const template = (name: string) => {
  const found = DEFAULT_ROLE_TEMPLATES.find((one) => one.name === name);
  if (!found) throw new Error(`no ready role ${name}`);
  return found.permissions;
};
export const role = (id: string, name: string, permissions: readonly string[], isSystemOwnerRole = false) => ({
  _id: id, orgId: "org-a", name, permissions: [...permissions], isSystemOwnerRole,
});
/** The owner's role carries another name, and one that is not the owner's is called OWNER. */
export const roles = {
  principal: role("r-principal", "Dealer principal", template("OWNER"), true),
  falseOwner: role("r-false", "OWNER", ["view:users"]),
  manager: role("r-manager", "MANAGER", template("MANAGER")),
  sales: role("r-sales", "SALES", template("SALES")),
  cashier: role("r-cashier", "Cashier", ["view:finance", "manage:everything"]),
};
export const person = (id: string, userName: string, of: { _id: string; name: string; isSystemOwnerRole: boolean }, more: object = {}) => ({
  _id: `m-${id}`, orgId: "org-a", userId: `u-${id}`, roleId: of._id, roleName: of.name, isSystemOwnerRole: of.isSystemOwnerRole,
  userName, userEmail: `${id}@example.test`, commissionRate: 0, excludeFromLeadAutoAssignment: false, ...more,
});
export const rami = person("rami", "Rami Haddad", roles.principal);
export const khaled = person("khaled", "Khaled Omar", roles.manager);
export const samer = person("samer", "Samer Nasser", roles.sales, { commissionRate: 5 });

/** Signs in as one of the people. */
export const as = (who: typeof rami, permissions = Object.values(roles).find((one) => one._id === who.roleId)!.permissions) => {
  server.rows["memberships:getMyMembership"] = {
    _id: who._id, userId: who.userId, roleId: who.roleId, roleName: who.roleName, isSystemOwnerRole: who.isSystemOwnerRole, permissions,
  };
};
export const team = (...people: object[]) => {
  server.rows["memberships:list"] = people;
};
/** What `memberships.remove` answers: the job it started, not the end of it. */
export const removal = (requiresClerkUserDeletion: boolean, status = "PENDING") => ({ jobId: "j-1", status, requiresClerkUserDeletion });

export function startAgain() {
  Object.assign(server, { whole: true, moreAsked: 0, asked: new Set(), sent: [], said: [], went: [], search: "", locale: "en" });
  server.answers = { "memberships:remove": async () => removal(false) };
  server.rows = {
    "roles:list": Object.values(roles),
    "orgSettings:get": { generatedLeadAutoAssignmentEnabled: true },
    "orgSettings:getCommissionMode": "AUTO_MEMBER",
    "tasks:dueSummary": { late: { count: 0, capped: false }, days: [], later: { count: 0, capped: false }, laterStart: 0, timeZone: "Asia/Amman" },
  };
  team(rami, khaled, samer);
  as(rami);
}

export const words = dictionaries.en;
export const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, name: string) => values[name]);
/** Page texts with the marks that keep a name's direction taken out. */
export const plain = (text: string | null | undefined) => (text ?? "").replace(/[\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
export const pageText = () => plain(document.body.textContent);
export const dialog = () => within(screen.getByRole("dialog"));
export const button = (name: string) => screen.queryByRole<HTMLButtonElement>("button", { name });
export const press = (name: string, where: { getByRole: typeof screen.getByRole } = screen) =>
  fireEvent.click(where.getByRole("button", { name }));
/** A press after a stopped or refused one: the reason is drawn a moment before the button can be pressed again. */
export const pressAgain = (name: string) => waitFor(() => press(name, dialog()));
export const isClosed =() => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
/** Opens a closed row of the page of one person. */
export const openRow = (title: string) => {
  const summary = [...document.querySelectorAll("summary")].find((one) => one.firstElementChild?.firstElementChild?.textContent === title);
  if (!summary) return null;
  fireEvent.click(summary);
  // jsdom does not send `toggle` by itself for a details element.
  const row = summary.parentElement as HTMLDetailsElement;
  fireEvent(row, new Event("toggle"));
  return within(row);
};
/** A change whose answer the test gives. */
export function held() {
  let give: (value: unknown) => void = () => undefined;
  const answer = new Promise<unknown>((resolve) => {
    give = resolve;
  });
  return { answer: () => answer, give: (value: unknown = null) => act(async () => give(value)) };
}
