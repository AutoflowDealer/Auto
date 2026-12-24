/**
 * The dealership's lead agent shadow switch against a stubbed Convex client: it reads and writes
 * its own setting, never the AI drafts one. The shared save-and-revert behaviour is covered by
 * aiSwitches.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { Id } from "@/convex/_generated/dataModel";

const stubs = vi.hoisted(() => ({
  save: vi.fn<(name: string, args: unknown) => Promise<unknown>>(),
  settings: undefined as { draftsEnabled: boolean; leadAgentShadowEnabled: boolean } | undefined,
}));

vi.mock("convex/react", () => ({
  useMutation: (reference: never) => (args: unknown) => stubs.save(getFunctionName(reference), args),
  useQuery: () => stubs.settings,
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
    isRtl: false,
    locale: "en",
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { OrgLeadAgentShadowSwitch } from "./OrgLeadAgentShadowSwitch";
import { toast } from "@/components/ui/sonner";

const ORG_ID = "org1" as Id<"organizations">;
const shadowSwitch = () => screen.getByRole("switch", { name: "Lead agent shadow mode" });

beforeEach(() => {
  stubs.save.mockReset().mockResolvedValue(null);
  stubs.settings = { draftsEnabled: true, leadAgentShadowEnabled: false };
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

afterEach(() => cleanup());

describe("OrgLeadAgentShadowSwitch", () => {
  test("shows the shadow setting, not the AI drafts one", () => {
    render(<OrgLeadAgentShadowSwitch orgId={ORG_ID} />);
    expect(shadowSwitch().getAttribute("aria-checked")).toBe("false");
  });

  test("saves through its own mutation only", async () => {
    render(<OrgLeadAgentShadowSwitch orgId={ORG_ID} />);
    fireEvent.click(shadowSwitch());
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(stubs.save.mock.calls).toEqual([["aiAdmin:setOrgLeadAgentShadow", { orgId: ORG_ID, enabled: true }]]);
  });

  test("goes back to the stored value when the save fails", async () => {
    stubs.save.mockRejectedValue(new Error("refused"));
    render(<OrgLeadAgentShadowSwitch orgId={ORG_ID} />);
    fireEvent.click(shadowSwitch());
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(shadowSwitch().getAttribute("aria-checked")).toBe("false");
  });

  test("says that nothing is sent to customers and links to this dealership's replies", () => {
    render(<OrgLeadAgentShadowSwitch orgId={ORG_ID} />);
    expect(screen.getByText(/nothing is sent to customers/i)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/admin/organizations/org1/lead-agent");
  });
});
