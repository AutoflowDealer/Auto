import { vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";

export const server = {
  rows: {} as Record<string, unknown>,
  read: [] as string[],
  sent: [] as [string, Record<string, unknown>][],
  answers: {} as Record<string, () => Promise<unknown>>,
  version: 0,
  listeners: new Set<() => void>(),
};

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    server.listeners.add(listener);
    return () => server.listeners.delete(listener);
  };
  return {
    useQuery: (ref: never, args: unknown) => {
      useSyncExternalStore(subscribe, () => server.version);
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      server.read.push(name);
      const row = server.rows[name];
      if (row instanceof Error) throw row;
      return row;
    },
    useConvex: () => ({ watchQuery: (ref: never) => ({ localQueryResult: () => server.rows[getFunctionName(ref)] }) }),
    useAction: (ref: never) => (args: Record<string, unknown>) => {
      const name = getFunctionName(ref);
      server.sent.push([name, args]);
      return (server.answers[name] ?? (async () => null))();
    },
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      const name = getFunctionName(ref);
      server.sent.push([name, args]);
      return (server.answers[name] ?? (async () => null))();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/website" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key }),
}));
