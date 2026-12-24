"use client";

import { useState } from "react";
import { CarFront } from "lucide-react";
import { Row, rowList } from "./SectionRows";

/** The allowlisted vehicle profile the cockpit queries serve (SCRUM-372). */
export interface DealVehicleCardProfile {
  make: string;
  model: string;
  year: number;
  color: string;
  mileage: number;
  photoUrl: string | null;
}

export interface DealVehicleCardVehicle {
  label: string;
  vin?: string;
  consigned: boolean;
  /** Absent or null when the vehicle row is gone, foreign or soft-deleted. */
  profile?: DealVehicleCardProfile | null;
}

/**
 * The car the deal is about — photo, identity and ownership.
 *
 * Carries ONLY what the server allowlisted: no cost, no source price, no notes.
 * A missing profile degrades to the label and VIN the screen has always had;
 * a missing or broken photo degrades to a silhouette of the same size, so the
 * card never shifts when an image fails.
 */
export function DealVehicleCard({
  vehicle,
  t,
  children,
}: Readonly<{
  vehicle: DealVehicleCardVehicle;
  t: (key: string) => string;
  /** Rendered under the ownership badge — the settlement-route question lives beside it. */
  children?: React.ReactNode;
}>) {
  const profile = vehicle.profile ?? null;
  // The URL that failed, not "a photo failed": a newer photo still gets its load attempt.
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  const photoUrl = profile?.photoUrl && profile.photoUrl !== failedPhotoUrl ? profile.photoUrl : null;
  const title = profile
    ? `${profile.make} ${profile.model} ${profile.year}`.trim()
    : vehicle.label;

  return (
    <div className="space-y-4" data-testid="deal-vehicle-card">
      <div className="flex aspect-[4/3] w-44 items-center justify-center overflow-hidden rounded-xl bg-muted">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Convex storage URLs have no stable dimensions; the frame fixes the size.
          <img
            src={photoUrl}
            alt={title}
            loading="lazy"
            className="h-full w-full object-cover"
            onError={() => setFailedPhotoUrl(photoUrl)}
            data-testid="deal-vehicle-photo"
          />
        ) : (
          <div
            className="flex flex-col items-center gap-1 text-muted-foreground"
            data-testid="deal-vehicle-photo-placeholder"
          >
            <CarFront className="h-10 w-10" aria-hidden />
            <span className="text-center text-sm">{t("DealVehicleNoPhoto")}</span>
          </div>
        )}
      </div>
      <dl className={rowList}>
        <Row label={t("Vehicle")}>
          <bdi>{title}</bdi>
        </Row>
        {vehicle.vin && (
          <Row label={t("VIN")}>
            <bdi dir="ltr" className="break-all">{vehicle.vin}</bdi>
          </Row>
        )}
        {profile && (
          <>
            <Row label={t("DealVehicleColor")}>
              <bdi>{profile.color || t("FactUnavailable")}</bdi>
            </Row>
            <Row label={t("DealVehicleMileage")}>
              <bdi className="tabular-nums">{profile.mileage.toLocaleString("en-US")}</bdi>{" "}
              {t("DealVehicleMileageUnit")}
            </Row>
          </>
        )}
      </dl>
      {/* A sentence, not a row: the text itself starts with "Ownership: …". */}
      <p>{vehicle.consigned ? t("OwnershipWithSupplier") : t("OwnershipWithDealership")}</p>
      {children}
    </div>
  );
}
