/** SCRUM-711: a refused upload must not reach saveDocumentFile. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "@/components/ui/sonner";
import { GENERIC_ERROR_MESSAGE } from "@/lib/errors";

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
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useDealDocumentActions } from "./useDealDocumentActions";

afterEach(() => { cleanup(); mutations.clear(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

async function upload(answer: Response) {
  vi.stubGlobal("fetch", vi.fn(async () => answer));
  const { result } = renderHook(() => useDealDocumentActions({
    orgId: "org_1" as Id<"organizations">,
    applicationId: "application_1" as Id<"financeApplications">,
    documents: [],
    trackRecorded: (async (action: () => Promise<unknown>) => { await action(); }) as never,
  }));
  await act(async () => {
    await result.current.onUpload(
      { _id: "document_1" as never, ruleId: "rule_1" as never },
      new File(["x"], "id.pdf", { type: "application/pdf" }),
    );
  });
  return mutations.get("documents:saveDocumentFile");
}

describe("deal document upload", () => {
  test.each([
    ["the upload is refused", new Response(JSON.stringify({ code: "BadRequest" }), { status: 400 })],
    ["the answer has no storage id", new Response(JSON.stringify({}), { status: 200 })],
    ["the storage id is blank", new Response(JSON.stringify({ storageId: " " }), { status: 200 })],
  ])("saves nothing when %s", async (_name, answer) => {
    expect(await upload(answer)).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(GENERIC_ERROR_MESSAGE);
  });

  test("saves the uploaded file", async () => {
    const save = await upload(new Response(JSON.stringify({ storageId: "storage_1" }), { status: 200 }));
    expect(save).toHaveBeenCalledWith({ orgId: "org_1", documentId: "document_1", fileId: "storage_1" });
  });
});
