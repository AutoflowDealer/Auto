/** SCRUM-711: a refused photo upload must not reach confirmListingImageUpload. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { toast } from "@/components/ui/sonner";
import { GENERIC_ERROR_MESSAGE } from "@/lib/errors";

const mutations = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
    useMutation: (reference: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(reference);
      if (!mutations.has(name)) mutations.set(name, vi.fn(async () => "https://upload.test/slot"));
      return mutations.get(name)!;
    },
  };
});
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import MarketplaceSellPage from "./page";

afterEach(() => { cleanup(); mutations.clear(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

async function pick(answer: Response) {
  const post = vi.fn(async () => answer);
  vi.stubGlobal("fetch", post);
  render(<MarketplaceSellPage />);
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("Photo input missing");
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File(["x"], "car.png", { type: "image/png" })] } });
  });
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  return mutations.get("marketplaceListings:confirmListingImageUpload");
}

describe("marketplace listing photo upload", () => {
  test.each([
    ["the upload is refused", new Response(JSON.stringify({ code: "BadRequest" }), { status: 400 })],
    ["the answer has no storage id", new Response(JSON.stringify({}), { status: 200 })],
    ["the storage id is blank", new Response(JSON.stringify({ storageId: " " }), { status: 200 })],
  ])("confirms nothing when %s", async (_name, answer) => {
    const confirm = await pick(answer);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(GENERIC_ERROR_MESSAGE));
    expect(confirm).not.toHaveBeenCalled();
  });

  test("confirms the uploaded photo", async () => {
    const confirm = await pick(new Response(JSON.stringify({ storageId: "storage_1" }), { status: 200 }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith({ storageId: "storage_1" }));
  });
});
