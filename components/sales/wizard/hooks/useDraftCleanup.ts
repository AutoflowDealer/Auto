import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type DraftRevision = { id: Id<"wizardDrafts">; savedAt: number };
export type HeldRevision = Promise<DraftRevision | undefined>;

/** The caller holds the same revision across retries, including another client's save. */
export function useDraftCleanup(orgId: Id<"organizations"> | null | undefined) {
  const clearDraft = useMutation(api.wizardDrafts.clearDraft);
  const busy = useRef(false);
  const [state, setState] = useState<"idle" | "clearing" | "failed" | "cleared" | "changed">("idle");

  async function discard(revision: DraftRevision | HeldRevision) {
    if (busy.current) return "busy";
    if (!orgId) {
      setState("failed");
      return "failed";
    }
    busy.current = true;
    setState("clearing");
    try {
      const expected = await revision;
      const result = expected ? await clearDraft({ orgId, expected }) : "cleared";
      const outcome = result === "changed" ? "changed" : "cleared";
      setState(outcome);
      return outcome;
    } catch {
      setState("failed");
      return "failed";
    } finally {
      busy.current = false;
    }
  }

  return { state, discard };
}
