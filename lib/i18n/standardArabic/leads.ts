import type { leadsAr } from "../domains/leads";

export const leadsStandard: Partial<Record<keyof typeof leadsAr, string>> = {
  AssignedTo: "مسند إلى",
};
