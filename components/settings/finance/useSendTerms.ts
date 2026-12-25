"use client";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Company, Terms } from "./companyTerms";
import { revisionOf } from "./useOpenedCompany";

/**
 * The one place a company's terms are sent from. They go with the revision of the company as it was
 * opened, so the server refuses them when somebody else changed it since. The declared parameters are
 * what the contract check reads: it does not follow a value out of a form.
 */
export function useSendTerms(orgId: Id<"organizations">) {
  const create = useMutation(api.finance.createCompany);
  const update = useMutation(api.finance.updateCompany);
  return {
    add: (terms: Terms) => create({ orgId, ...terms }),
    change: (opened: Company, terms: Terms) =>
      update({ id: opened._id, orgId, expectedEditRevision: revisionOf(opened), ...terms }),
  };
}
