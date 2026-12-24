"use client";
import { createContext, useContext, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useParams } from "next/navigation";
import { useOrg } from "@/components/providers/OrgProvider";
import { useReservationDrafts } from "@/components/vehicles/useReservationDrafts";
import { useCommandIdentity, type CommandIdentity } from "@/hooks/useCommandIdentity";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { usePendingDepositPayouts, type PendingDepositPayouts } from "@/hooks/usePendingDepositPayouts";

type Attempts = Readonly<{
  /** The key of each car's reservation that got no answer yet. */
  reservationKeys: RefObject<Map<string, string>>;
  typed: ReturnType<typeof useReservationDrafts>;
  commandId: CommandIdentity;
  pendingPayouts: PendingDepositPayouts;
}>;

const CarAttemptsContext = createContext<Attempts | null>(null);

/**
 * What must outlive one car's page: the keys of attempts that got no answer, and what was typed for a reservation.
 * Next.js keeps a layout mounted while the page under it changes, so going to another car and back sends the same
 * attempt again instead of a second one.
 */
function AttemptsOfOrg({ children }: Readonly<{ children: ReactNode }>) {
  const { vehicleId } = useParams<{ vehicleId?: string }>();
  const settings = useOrgSettings();
  const reservationKeys = useRef<Map<string, string>>(new Map());
  // The expiry is filled in once the dealership's own hold time is known, never from a guess before that.
  const typed = useReservationDrafts(vehicleId, vehicleId !== undefined && settings !== undefined, settings?.reservationHoldDays);
  const commandId = useCommandIdentity();
  const pendingPayouts = usePendingDepositPayouts(commandId.retire);
  const attempts = useMemo(
    () => ({ reservationKeys, typed, commandId, pendingPayouts }),
    [typed, commandId, pendingPayouts],
  );
  return <CarAttemptsContext value={attempts}>{children}</CarAttemptsContext>;
}

export function CarAttempts({ children }: Readonly<{ children: ReactNode }>) {
  const { activeOrgId } = useOrg();
  return <AttemptsOfOrg key={activeOrgId ?? ""}>{children}</AttemptsOfOrg>;
}

export function useCarAttempts(): Attempts {
  const attempts = useContext(CarAttemptsContext);
  if (!attempts) throw new Error("useCarAttempts needs <CarAttempts> above it");
  return attempts;
}
