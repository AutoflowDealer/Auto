import { getDictionary } from "../../lib/i18n/dictionaries";

const en = getDictionary("en");
const ar = getDictionary("ar");

/**
 * What the browser tests look for on the Leads screen. components/leads/LeadPageAuthority.test.tsx and
 * LeadDialogAuthority.test.tsx look for the same names on the real components, so a renamed button fails there first.
 */
export const LEADS = {
  search: en.ProspectSearch,
  list: en.ProspectOpenList,
  add: en.ProspectAdd,
  customer: en.ProspectWho,
  source: en.ProspectSource,
  save: en.ProspectAddIt,
  added: en.ProspectSaidAdded,
} as const;

/** The button that adds a lead, in either language: a role audit does not choose the language. */
export const ADD_LEAD = new RegExp(`^(${en.ProspectAdd}|${ar.ProspectAdd})$`);
