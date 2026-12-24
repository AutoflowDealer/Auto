import { carShapeFor, type CarShapeName } from "@/components/page-kit/CarShape";

const YEAR_FIRST = /^\d{4}\s+/;

/** The lists serve one text, "2024 Kia Sportage". Beside a picture the year is left out. */
export function carWithoutYear(vehicleDesc: string): string {
  return vehicleDesc.replace(YEAR_FIRST, "").trim();
}

/** The same car name always gets the same mark, whatever its year. */
export function carShapeOf(vehicleDesc: string): CarShapeName {
  return carShapeFor({ make: "", model: carWithoutYear(vehicleDesc) });
}
