import type { PublicVehicle } from "./theme-props";

export function vehicleLabel(vehicle: PublicVehicle, ar: boolean) {
  if (vehicle.status === "SOLD") return ar ? "مباعة" : "Sold";
  if (vehicle.websiteCondition === "new") return ar ? "جديدة" : "New";
  if (vehicle.websiteCondition === "used") return ar ? "مستعملة" : "Used";
  return vehicle.status === "AVAILABLE" ? (ar ? "متوفرة" : "Available") : "";
}

export function mileageText(km: number | null, ar: boolean) {
  return km == null ? null : km.toLocaleString(ar ? "ar-JO" : "en") + (ar ? " كم" : " km");
}

export function heroDescription(copy: string | undefined, fallback: string) {
  return !copy || copy === "Browse public inventory and contact the dealership directly." ? fallback : copy;
}
