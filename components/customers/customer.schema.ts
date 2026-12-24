import * as z from "zod";
import type { Customer } from "./customerView";

/** The fields of the customer dialog in their order, and the text key of each label. */
export const CUSTOMER_FIELDS = [
  ["firstName", "FolkFirstName"],
  ["lastName", "FolkLastName"],
  ["phone", "FolkPhone"],
  ["whatsapp", "FolkWhatsAppOther"],
  ["email", "FolkEmail"],
  ["nationalId", "FolkNationalId"],
  ["address", "FolkAddress"],
] as const;
export type CustomerField = (typeof CUSTOMER_FIELDS)[number][0];
export type CustomerValues = Record<CustomerField, string>;

export const customerValues = (customer?: Customer): CustomerValues => ({
  firstName: customer?.firstName ?? "",
  lastName: customer?.lastName ?? "",
  phone: customer?.phone ?? "",
  whatsapp: customer?.whatsapp ?? "",
  email: customer?.email ?? "",
  nationalId: customer?.nationalId ?? "",
  address: customer?.address ?? "",
});

const email = z.email();

/**
 * What is wrong with each field, as a text key.
 *
 * Changing an existing customer allows an empty surname. Contacts created from a social profile
 * can legitimately have only one name (an Instagram handle, or a person who goes by a mononym),
 * and their phone or address must be changeable without inventing a family name. Adding a
 * customer by hand still requires both.
 */
export function customerMistakes(
  values: CustomerValues,
  before: CustomerValues,
  isNew: boolean,
): Partial<Record<CustomerField, string>> {
  const found: Partial<Record<CustomerField, string>> = {};
  const wrote = values.email.trim();
  if (!values.firstName.trim()) found.firstName = "FolkNeedFirst";
  if (isNew && !values.lastName.trim()) found.lastName = "FolkNeedLast";
  // An old email that nobody touched is not sent, so it does not stop the rest from being saved.
  if (wrote && values.email !== before.email && !email.safeParse(wrote).success) found.email = "FolkBadEmail";
  // Two customers with an emptied email would count as having the same one, so the server cannot take it yet.
  if (!wrote && before.email) found.email = "FolkEmailStays";
  return found;
}
