/** The customer picker's lookups by telephone number (`convex/customers.ts`). */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { normalizePhone } from "./dedup";
import { phoneForms } from "./phoneForms";

function byPhone(ctx: QueryCtx, orgId: Id<"organizations">, phone: string, limit: number) {
  return ctx.db
    .query("customers")
    .withIndex("by_org_phone", (q) => q.eq("orgId", orgId).eq("phone", phone))
    .filter((q) => q.neq(q.field("isDeleted"), true))
    .take(limit);
}

/** As typed, normalized, and the local or international spelling of a full Jordanian number. */
export function exactPhoneLookups(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  searchTerm: string,
  limit: number
): Promise<Doc<"customers">[]>[] {
  const trimmed = searchTerm.trim();
  const normalized = normalizePhone(searchTerm);
  const lookups = [byPhone(ctx, orgId, trimmed, limit)];
  if (normalized && normalized !== trimmed) lookups.push(byPhone(ctx, orgId, normalized, limit));
  const digitsOnly = trimmed.replace(/\D/g, "");
  if (digitsOnly.length >= 9) {
    if (digitsOnly.startsWith("962") && digitsOnly.length === 12) {
      lookups.push(byPhone(ctx, orgId, `0${digitsOnly.slice(3)}`, limit));
    } else if (digitsOnly.startsWith("07") && digitsOnly.length === 10) {
      lookups.push(byPhone(ctx, orgId, `+962${digitsOnly.slice(1)}`, limit));
    }
  }
  return lookups;
}

/** Every other way a Jordanian mobile may have been stored, added only while the list has room. */
export async function addOtherPhoneForms(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  searchTerm: string,
  matches: Map<Id<"customers">, Doc<"customers">>,
  limit: number
): Promise<void> {
  for (const phone of phoneForms(searchTerm.trim())) {
    if (matches.size >= limit) return;
    // A full page, not only the room left: rows already matched must not take up a new one's place.
    for (const customer of await byPhone(ctx, orgId, phone, limit)) {
      if (matches.size >= limit) return;
      matches.set(customer._id, customer);
    }
  }
}
