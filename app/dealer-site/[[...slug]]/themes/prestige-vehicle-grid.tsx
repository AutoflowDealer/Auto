import { Car } from "lucide-react";
import { DealerAnchor } from "../dealer-link";
import type { PublicVehicle } from "./theme-props";
import { mileageText, vehicleLabel } from "./vehicle-copy";

export function PrestigeVehicleGrid({ vehicles, isArabic, primary, formatPrice, noVehiclesLabel }: {
  vehicles: PublicVehicle[];
  isArabic: boolean;
  primary: string;
  formatPrice: (p: number | null) => string;
  noVehiclesLabel: string;
}) {
  if (!vehicles.length) {
    return (
      <div style={{ border: "1px dashed #2a2a2a", borderRadius: 4, padding: 64, textAlign: "center", color: "#444" }}>
        {noVehiclesLabel}
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}>
      {vehicles.map((v) => (
        <DealerAnchor key={v.id} href={`/inventory/${v.slug}`} className="pt-card-vehicle" style={{ display: "block", textDecoration: "none" }}>
          <div style={{ aspectRatio: "16/10", overflow: "hidden", position: "relative", background: "#1a1a1a" }}>
            {v.imageUrls?.[0] ? (
              <img src={v.imageUrls?.[0]} alt="" className="pt-vehicle-img" />
            ) : (
              <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "#333" }}>
                <Car size={40} />
              </div>
            )}
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to top, rgba(0,0,0,0.82) 0%, transparent 55%)" }} />
            <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, padding: 16 }}>
              <p style={{ color: "#fff", fontWeight: 900, fontSize: 17, lineHeight: 1.2 }}>{v.year} {v.make} {v.model}</p>
              {v.trim && <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 12, marginTop: 2 }}>{v.trim}</p>}
            </div>
            <span style={{ position: "absolute", top: 12, right: 12, background: primary, color: "#fff", fontSize: 9, fontWeight: 700, letterSpacing: "0.2em", textTransform: "uppercase", padding: "3px 7px", borderRadius: 2 }}>{vehicleLabel(v, isArabic)}</span>
          </div>
          <div style={{ padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <p style={{ fontWeight: 900, fontSize: 17, color: primary }}>{formatPrice(v.price)}</p>
            {v.mileage != null && <p style={{ fontSize: 12, color: "#555" }}>{mileageText(v.mileage, isArabic)}</p>}
          </div>
        </DealerAnchor>
      ))}
    </div>
  );
}
