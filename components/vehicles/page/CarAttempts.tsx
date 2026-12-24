"use client";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useParams } from "next/navigation";
import { useOrg } from "@/components/providers/OrgProvider";
import { useReservationDrafts } from "@/components/vehicles/useReservationDrafts";
import { useCommandIdentity, type CommandIdentity } from "@/hooks/useCommandIdentity";
import type { KeptForm } from "@/hooks/useKeptForm";
import { usePendingDepositPayouts, type PendingDepositPayouts } from "@/hooks/usePendingDepositPayouts";
import { useCarSettings } from "./useCarSettings";

type Slot = { draftRef: RefObject<unknown>; keyRef: RefObject<string | null> };
type Attempts = Readonly<{
  /** The key of each car's reservation that got no answer yet. */
  reservationKeys: RefObject<Map<string, string>>;
  typed: ReturnType<typeof useReservationDrafts>;
  commandId: CommandIdentity;
  pendingPayouts: PendingDepositPayouts;
  kept: Readonly<Record<string, unknown>>;
  keep: (name: string, value: unknown) => void;
  slotOf: (name: string) => Slot;
}>;

const CarAttemptsContext = createContext<Attempts | null>(null);

/**
 * What must outlive one car's page: the keys of attempts that got no answer, what was typed, and what is being sent.
 * Next.js keeps a layout mounted while the page under it changes, so going to another car and back sends the same
 * attempt again instead of a second one.
 */
function AttemptsOfOrg({ children }: Readonly<{ children: ReactNode }>) {
  const { vehicleId } = useParams<{ vehicleId?: string }>();
  const settings = useCarSettings();
  const reservationKeys = useRef<Map<string, string>>(new Map());
  // The expiry is filled in once the dealership's own hold time is known, never from a guess before that.
  const typed = useReservationDrafts(vehicleId, vehicleId !== undefined && settings !== undefined, settings?.reservationHoldDays);
  const commandId = useCommandIdentity();
  const pendingPayouts = usePendingDepositPayouts(commandId.retire);
  const [kept, setKept] = useState<Readonly<Record<string, unknown>>>({});
  const keep = useCallback((name: string, value: unknown) => setKept((before) => ({ ...before, [name]: value })), []);
  const slots = useRef<Map<string, Slot>>(new Map());
  const slotOf = useCallback((name: string) => {
    const slot = slots.current.get(name) ?? { draftRef: { current: undefined }, keyRef: { current: null } };
    slots.current.set(name, slot);
    return slot;
  }, []);
  const attempts = useMemo(
    () => ({ reservationKeys, typed, commandId, pendingPayouts, kept, keep, slotOf }),
    [typed, commandId, pendingPayouts, kept, keep, slotOf],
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

/**
 * State that stays with what `name` names, whatever car is on the screen. An answer that comes late is written under the
 * name it was sent for.
 */
export function useKept<T>(name: string, initial: T): readonly [T, (value: T) => void] {
  const { kept, keep } = useCarAttempts();
  return [name in kept ? (kept[name] as T) : initial, (value) => keep(name, value)];
}

/** A window's form, kept under `name`. */
export function useCarForm<T>(name: string): KeptForm<T> {
  const { slotOf } = useCarAttempts();
  const [sending, setSending] = useKept(`sending/${name}`, false);
  const slot = slotOf(name);
  return { draftRef: slot.draftRef as RefObject<T | undefined>, keyRef: slot.keyRef, sending, setSending };
}
