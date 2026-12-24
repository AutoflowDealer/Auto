import { isPlaceholderVin } from "@/convex/utils/vin";

/**
 * What is stored while the chassis number is not known: `SOURCING-` for a car on order
 * (`convex/utils/vehicleIntake.ts`), `IMPORT-` for a car from a file (`convex/utils/vehicleImportWrite.ts`).
 */
const NOT_KNOWN_YET = /^(?:SOURCING|IMPORT)-/i;

/** The chassis number to show a person, or null when what is stored only stands in for one. */
export function realVin(vin: string | null | undefined): string | null {
  const stored = vin?.trim() ?? "";
  return isPlaceholderVin(stored) || NOT_KNOWN_YET.test(stored) ? null : stored;
}
