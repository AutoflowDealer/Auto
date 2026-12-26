"use client";

import { useEffect } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";

/**
 * Reads one customer by id and reports the record. It renders nothing, so a
 * boundary around it can absorb the query's error (a deleted customer, a
 * refused or failed read) without taking the wizard down.
 */
export function CustomerRecordRead({
  orgId,
  customerId,
  onRead,
  onMissing,
}: {
  orgId: Id<"organizations">;
  /** Unchecked text (link or saved draft): the query's validator decides. */
  customerId: string;
  onRead: (customer: Doc<"customers">) => void;
  onMissing: () => void;
}) {
  const customer = useQuery(api.customers.get, { orgId, customerId: customerId as Id<"customers"> });

  useEffect(() => {
    if (customer && customer._id === customerId) onRead(customer);
    else if (customer === null) onMissing();
  }, [customer, customerId, onRead, onMissing]);

  return null;
}
