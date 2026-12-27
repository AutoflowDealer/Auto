"use client";
import { useMemo } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePickerAvailability, type PickerAvailability } from "./usePickerAvailability";

export type PickerCar = FunctionReturnType<typeof api.vehicles.listAll>[number];

export interface PickerCars {
  /** Cars that can go in a quote; undefined while they load. */
  cars: PickerCar[] | undefined;
  /** Sold, archived and the like: found by search only, to source another like them. */
  others: PickerCar[];
  /** The server's verdict per car (SCRUM-636); one it does not cover is uncertain, never free. */
  availability: ReadonlyMap<string, PickerAvailability>;
}

export function usePickerCars(orgId: Id<"organizations"> | null | undefined): PickerCars {
  const available = useQuery(
    api.vehicles.listAll,
    orgId ? { orgId, status: "AVAILABLE", includeReserved: true } : "skip"
  );
  // A car sourced inside the wizard is in SOURCING and must be there at once.
  const sourcing = useQuery(api.vehicles.listAll, orgId ? { orgId, status: "SOURCING" } : "skip");
  const all = useQuery(api.vehicles.listAll, orgId ? { orgId } : "skip");

  const cars = useMemo(() => (available && sourcing ? [...available, ...sourcing] : undefined), [available, sourcing]);
  const ids = useMemo(() => (cars ?? []).map((car) => String(car._id)), [cars]);
  const others = useMemo(() => {
    const pickable = new Set(ids);
    return cars ? (all ?? []).filter((car) => !pickable.has(car._id)) : [];
  }, [all, cars, ids]);
  const availability = usePickerAvailability(orgId, ids);
  return { cars, others, availability };
}

export function matchesSearch(car: PickerCar, search: string): boolean {
  const asked = search.trim().toLowerCase();
  if (!asked) return true;
  const facts = [car.make, car.model, String(car.year), car.vin, car.color, `${car.make} ${car.model}`, `${car.year} ${car.make} ${car.model}`];
  return facts.some((fact) => fact?.toLowerCase().includes(asked));
}

export const carName = (car: Pick<PickerCar, "year" | "make" | "model" | "trim">) =>
  [car.year, car.make, car.model, car.trim].filter(Boolean).join(" ");
