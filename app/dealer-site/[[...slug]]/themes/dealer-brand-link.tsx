import { Car } from "lucide-react";
import Link from "../dealer-link";
import type { PublicSite } from "./theme-props";

type BrandProps = Readonly<{
  profile: PublicSite["profile"];
  primary: string;
  variant: "avant" | "velocity" | "prestige";
}>;

export function DealerBrandLink({ profile, primary, variant }: BrandProps) {
  const prestige = variant === "prestige";
  const velocity = variant === "velocity";
  const size = velocity ? 38 : 36;
  const fontSize = velocity ? 16 : 15;
  return (
    <Link href="/" style={{ display: "flex", minWidth: 0, alignItems: "center", gap: 12, textDecoration: "none" }}>
      {profile.logoUrl ? (
        <img src={profile.logoUrl} alt={profile.dealershipName} style={{
          height: size, width: "auto", minWidth: 0, maxWidth: velocity ? 150 : 140, objectFit: "contain",
          filter: variant === "avant" ? "brightness(0) invert(1)" : undefined,
        }} />
      ) : (
        <>
          <div style={{ flexShrink: 0, width: size, height: size, background: variant === "avant" ? "rgba(255,255,255,0.2)" : primary,
            borderRadius: prestige ? 4 : 8, display: "grid", placeItems: "center" }}>
            <Car size={prestige ? 16 : 18} color={prestige ? "#000" : "#fff"} aria-hidden="true" />
          </div>
          <span title={profile.dealershipName} className="min-w-0 truncate" style={{ fontSize: prestige ? 13 : fontSize, fontWeight: 700, color: velocity ? "#0f172a" : "#fff",
            letterSpacing: prestige ? "0.15em" : undefined, textTransform: prestige ? "uppercase" : undefined }}>
            {profile.dealershipName}
          </span>
        </>
      )}
    </Link>
  );
}
