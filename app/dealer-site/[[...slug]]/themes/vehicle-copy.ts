import type { PublicSite, PublicVehicle } from "./theme-props";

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
  return copy == null || copy === "Browse public inventory and contact the dealership directly." ? fallback : copy;
}

/** Localize the two historical setup defaults without replacing empty, dealer-edited values. */
export function displayProfile(profile: PublicSite["profile"], ar: boolean, subtitle: string) {
  if (!ar) return profile;
  const { heroTitle, heroSubtitle, dealershipName } = profile;
  const seeded = heroSubtitle === "Browse our public inventory and contact our team." ||
    heroSubtitle === "Browse public inventory and contact the dealership directly.";
  return {
    ...profile,
    heroTitle: heroTitle === dealershipName + " inventory" ? "سيارات " + dealershipName :
      heroTitle === "Create your dealership website" ? "اختر سيارتك القادمة" : heroTitle,
    heroSubtitle: seeded ? subtitle : heroSubtitle,
  };
}
