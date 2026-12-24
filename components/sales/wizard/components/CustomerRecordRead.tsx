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
}: {
  orgId: Id<"organizations">;
  customerId: Id<"customers">;
  onRead: (customer: Doc<"customers">) => void;
}) {
  const customer = useQuery(api.customers.get, { orgId, customerId });

  useEffect(() => {
    if (customer && customer._id === customerId) onRead(customer);
  }, [customer, customerId, onRead]);

  return null;
}
