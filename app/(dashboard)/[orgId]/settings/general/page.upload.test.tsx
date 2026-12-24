/** SCRUM-711: a logo upload without a storage id must not reach orgSettings.upsert. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "@/components/ui/sonner";

const mutations = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useMutation: (reference: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(reference);
      if (!mutations.has(name)) mutations.set(name, vi.fn(async () => "https://upload.test/slot"));
      return mutations.get(name)!;
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org_1/settings/general" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => null }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import GeneralSettingsPage from "./page";

afterEach(() => { cleanup(); mutations.clear(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

async function pick(answer: Response | Promise<Response>) {
  const post = vi.fn(async () => answer);
  vi.stubGlobal("fetch", post);
  render(<GeneralSettingsPage />);
  const input = document.querySelector<HTMLInputElement>("#logo-upload");
  if (!input) throw new Error("Logo input missing");
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File(["x"], "logo.png", { type: "image/png" })] } });
  });
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  return mutations.get("orgSettings:upsert");
}

describe("organization logo upload", () => {
  test.each([
    ["the upload is refused", new Response(JSON.stringify({ code: "BadRequest" }), { status: 400 })],
    ["the answer has no storage id", new Response(JSON.stringify({}), { status: 200 })],
    ["the storage id is blank", new Response(JSON.stringify({ storageId: " " }), { status: 200 })],
  ])("saves nothing when %s", async (_name, answer) => {
    const save = await pick(answer);
    expect((await screen.findByRole("alert")).textContent).toBe("SetDetLogoFailed");
    expect(save).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  test("saves the uploaded logo", async () => {
    const save = await pick(new Response(JSON.stringify({ storageId: "storage_1" }), { status: 200 }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ orgId: "org_1", logoStorageId: "storage_1" }));
  });

  test("is busy by itself while it uploads: the rest of the form can still be used", async () => {
    let finish = (_answer: Response) => {};
    await pick(new Promise<Response>((done) => { finish = done; }));
    expect(document.querySelector<HTMLInputElement>("#logo-upload")?.disabled).toBe(true);
    expect(screen.getByRole("button", { name: "SetDetSave" })).toHaveProperty("disabled", false);
    finish(new Response(JSON.stringify({ storageId: "storage_1" }), { status: 200 }));
    await waitFor(() => expect(document.querySelector<HTMLInputElement>("#logo-upload")?.disabled).toBe(false));
  });
});
