import { Car } from "lucide-react";
import { DealerAnchor } from "../dealer-link";
import type { PublicVehicle } from "./theme-props";
import { mileageText, vehicleLabel } from "./vehicle-copy";

export function VelocityVehicleGrid({ vehicles, isArabic, primary, secondary, formatPrice, noVehiclesLabel }: {
  vehicles: PublicVehicle[];
  isArabic: boolean;
  primary: string;
  secondary: string;
  formatPrice: (p: number | null) => string;
  noVehiclesLabel: string;
}) {
  if (!vehicles.length) {
    return (
      <div style={{ border: "2px dashed #e2e8f0", borderRadius: 10, padding: 64, textAlign: "center", color: "#94a3b8" }}>
        {noVehiclesLabel}
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}>
      {vehicles.map((v) => (
        <DealerAnchor key={v.id} href={`/inventory/${v.slug}`} className="vl-card">
          <div style={{ aspectRatio: "16/10", overflow: "hidden", background: "#f1f5f9", position: "relative" }}>
            {v.imageUrls?.[0] ? (
              <img src={v.imageUrls?.[0]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", transition: "transform 0.4s ease", display: "block" }}
                onMouseEnter={e => (e.currentTarget.style.transform = "scale(1.04)")}
                onMouseLeave={e => (e.currentTarget.style.transform = "scale(1)")}
              />
            ) : (
              <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "#cbd5e1" }}>
                <Car size={40} />
              </div>
            )}
            <span style={{ position: "absolute", top: 10, left: 10, background: `${primary}e8`, color: "#fff", fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", padding: "3px 8px", borderRadius: 100 }}>
              {vehicleLabel(v, isArabic)}
            </span>
          </div>
          <div style={{ padding: "16px 18px", borderLeft: `3px solid ${primary}` }}>
            <h3 style={{ fontWeight: 700, fontSize: 16, color: "#0f172a", marginBottom: 4 }}>
              {v.year} {v.make} {v.model}
            </h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
              {[v.trim, mileageText(v.mileage, isArabic), v.transmission].filter(Boolean).map((spec) => (
                <span key={spec} style={{ background: "#f1f5f9", color: "#64748b", fontSize: 11, fontWeight: 500, padding: "2px 8px", borderRadius: 100 }}>{spec}</span>
              ))}
            </div>
            <p style={{ fontWeight: 800, fontSize: 18, color: primary }}>{formatPrice(v.price)}</p>
          </div>
        </DealerAnchor>
      ))}
    </div>
  );
}
