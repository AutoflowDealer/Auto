import { Car } from "lucide-react";
import { DealerAnchor } from "../dealer-link";
import type { PublicVehicle } from "./theme-props";
import { mileageText, vehicleLabel } from "./vehicle-copy";

export function AvantVehicleGrid({ vehicles, isArabic, primary, secondary, formatPrice, noVehiclesLabel, featured }: {
  vehicles: PublicVehicle[];
  isArabic: boolean;
  primary: string;
  secondary: string;
  formatPrice: (p: number | null) => string;
  noVehiclesLabel: string;
  featured?: boolean;
}) {
  if (!vehicles.length) {
    return (
      <div style={{ border: "2px dashed #e2e8f0", borderRadius: 16, padding: 64, textAlign: "center", color: "#94a3b8" }}>
        {noVehiclesLabel}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))" }}>
      {vehicles.map((v, i) => (
        <DealerAnchor
          key={v.id}
          href={`/inventory/${v.slug}`}
          className={featured && i === 0 ? "av-card-featured" : "av-card"}
        >
          <div style={{ aspectRatio: featured && i === 0 ? "21/9" : "16/10", overflow: "hidden", position: "relative", background: "#f1f5f9" }}>
            {v.imageUrls?.[0] ? (
              <img src={v.imageUrls?.[0]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            ) : (
              <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "#cbd5e1" }}>
                <Car size={48} />
              </div>
            )}
            <span style={{ position: "absolute", top: 12, left: 12, background: `linear-gradient(135deg, ${primary}, ${secondary})`, color: "#fff", fontSize: 9, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", padding: "3px 10px", borderRadius: 100 }}>
              {vehicleLabel(v, isArabic)}
            </span>
          </div>
          <div style={{ padding: "16px 20px 20px" }}>
            <h3 style={{ fontWeight: 800, fontSize: featured && i === 0 ? 22 : 17, color: "#1a1a2e", marginBottom: 6 }}>
              {v.year} {v.make} {v.model}
            </h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
              {[v.trim, mileageText(v.mileage, isArabic)].filter(Boolean).map((s) => (
                <span key={s} style={{ background: "#f1f5f9", color: "#64748b", fontSize: 11, fontWeight: 500, padding: "3px 10px", borderRadius: 100 }}>{s}</span>
              ))}
            </div>
            <p style={{ fontWeight: 900, fontSize: featured && i === 0 ? 22 : 18, background: `linear-gradient(135deg, ${primary}, ${secondary})`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
              {formatPrice(v.price)}
            </p>
          </div>
        </DealerAnchor>
      ))}
    </div>
  );
}
