"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export const CREATE_EXPENSES_PERMISSION = "create:expenses";

/** The server checks each operation separately after the employee enters chat. */
export function useExpenseAssistantAvailable(
  orgId: Id<"organizations"> | null | undefined,
): boolean {
  // Active members can use personal inboxes even with an empty custom role.
  const availability = useQuery(
    api.aiAssistant.getAvailability,
    orgId ? { orgId } : "skip",
  );
  return availability?.enabled === true;
}
