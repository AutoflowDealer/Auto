import Link from "next/link";
import { Car, Heart } from "lucide-react";
import type { PublicSite, PublicVehicle, ThemeProps } from "./theme-props";
import { estimateMonthlyInstallment } from "./kinetic-shared";

type Condition = "" | "new" | "used";
export type Payment = "cash" | "monthly";
export type Filters = { condition: Condition; payment: Payment; make: string; fuel: string; budget: number; query: string; sort: string };
export type Localize = (ar: string, en: string) => string;
export type SiteHref = (path: string, filters?: Filters) => string;

export const CONDITIONS = ["", "new", "used"] as const;
const FINANCE_DOWN_PAYMENT = 0.2;
export const HOME_BUDGET = {
  cash: { min: 1000, max: 400_000, step: 500 },
  monthly: { min: 50, max: 5_000, step: 10 },
} as const;

export function homeSearchFilters(filters: Filters): Filters {
  const { min, max, step } = HOME_BUDGET[filters.payment];
  const snapped = min + Math.round((Math.max(min, filters.budget) - min) / step) * step;
  // The top position means any budget. Only the inventory screen has a text search.
  const budget = filters.budget && snapped < max ? snapped : 0;
  return { ...filters, budget, query: "" };
}

export function conditionName(value: Condition, copy: Localize) {
  if (value === "new") return copy("جديدة", "New");
  if (value === "used") return copy("مستعملة", "Used");
  return copy("الكل", "All");
}

export function readFilters(params: URLSearchParams): Filters {
  const condition = params.get("condition");
  const budget = Number(params.get("budget"));
  return {
    condition: condition === "new" || condition === "used" ? condition : "",
    payment: params.get("payment") === "monthly" ? "monthly" : "cash",
    make: params.get("make") ?? "",
    fuel: params.get("fuel") ?? "",
    query: params.get("q") ?? "",
    sort: params.get("sort") ?? "",
    budget: Number.isFinite(budget) && budget > 0 ? budget : 0,
  };
}

export function availableFilters(
  requested: Filters,
  makes: readonly string[],
  fuels: readonly string[],
  publishedPrice: boolean,
  financeEnabled: boolean,
): Filters {
  const payment = publishedPrice && financeEnabled ? requested.payment : "cash";
  const sortAllowed = requested.sort === "mileage" || (publishedPrice && requested.sort === "price");
  return {
    ...requested,
    make: makes.includes(requested.make) ? requested.make : "",
    fuel: fuels.includes(requested.fuel) ? requested.fuel : "",
    sort: sortAllowed ? requested.sort : "",
    payment,
    budget: publishedPrice && payment === requested.payment ? requested.budget : 0,
  };
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[\s-]+/g, "");
}

export function bloomMonthlyPrice(vehicle: PublicVehicle, financeCompany: PublicSite["financeCompany"]) {
  if (vehicle.price == null || vehicle.price <= 0) return null;
  const months = Math.min(financeCompany?.maxTermMonths ?? 60, 60);
  return estimateMonthlyInstallment({
    financeCompany,
    vehiclePrice: vehicle.price,
    downPayment: vehicle.price * FINANCE_DOWN_PAYMENT,
    termMonths: months,
  })?.monthlyInstallment ?? null;
}

export function matchesFilters(vehicle: PublicVehicle, filters: Filters, company: PublicSite["financeCompany"]) {
  const text = normalize([vehicle.make, vehicle.model, vehicle.year, vehicle.trim].join(" "));
  if (filters.query && !text.includes(normalize(filters.query))) return false;
  if (filters.make && vehicle.make !== filters.make) return false;
  if (filters.fuel && vehicle.fuelType !== filters.fuel) return false;
  if (!filters.budget) return true;
  const amount = filters.payment === "cash" ? vehicle.price : bloomMonthlyPrice(vehicle, company);
  return amount != null && amount <= filters.budget;
}

export function sortedVehicles(vehicles: PublicVehicle[], sort: string) {
  if (sort === "price") return [...vehicles].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  if (sort === "mileage") return [...vehicles].sort((a, b) => (a.mileage ?? Infinity) - (b.mileage ?? Infinity));
  return vehicles;
}

export function VehicleCard({ vehicle, copy, href, props, saved, onSave }: {
  vehicle: PublicVehicle; copy: Localize; href: SiteHref; props: ThemeProps; saved: boolean; onSave: () => void;
}) {
  const title = [vehicle.make, vehicle.model, vehicle.year].join(" ");
  const image = vehicle.imageUrls?.[0];
  const monthly = props.site.sections?.["finance.calculator"] === true ? bloomMonthlyPrice(vehicle, props.site.financeCompany) : null;
  return <article className="card">
    <div className="ph">{image ? <img src={image} alt={title} loading="lazy" /> : <Car aria-hidden="true" />}</div>
    <div className="in">
      <h3><Link href={href("/inventory/" + encodeURIComponent(vehicle.slug))}><bdi>{title}</bdi></Link></h3>
      <p className="meta">
        {vehicle.websiteCondition && <span>{conditionName(vehicle.websiteCondition, copy)}</span>}
        {vehicle.mileage != null && <span><bdi>{vehicle.mileage.toLocaleString("en-US")}</bdi> {copy("كم", "km")}</span>}
        {vehicle.fuelType && <span>{vehicle.fuelType}</span>}
      </p>
      <div className="row">
        <div>
          <p className="price"><bdi>{props.formatPrice(vehicle.price)}</bdi></p>
          {monthly != null && <p className="per">{copy("تقديرياً", "About")} <bdi>{props.formatPrice(Math.round(monthly))}</bdi> {copy("شهرياً", "a month")}</p>}
        </div>
        <button type="button" className="fav" aria-label={copy("حفظ ", "Save ") + title} aria-pressed={saved} onClick={onSave}>
          <Heart className="i" fill={saved ? "currentColor" : "none"} />
        </button>
      </div>
    </div>
  </article>;
}
