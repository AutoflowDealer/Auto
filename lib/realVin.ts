import { isPlaceholderVin } from "@/convex/utils/vin";

/** What `convex/utils/vehicleIntake.ts` stores for a car on order whose chassis number is not known yet. */
const ON_ORDER = /^SOURCING-/i;

/** The chassis number to show a person, or null when what is stored only stands in for one. */
export function realVin(vin: string | null | undefined): string | null {
  const stored = vin?.trim() ?? "";
  return isPlaceholderVin(stored) || ON_ORDER.test(stored) ? null : stored;
}
