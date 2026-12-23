import { useCallback, useState } from "react";

type ReservationDraft = Readonly<{ customerId: string; deposit: string; expiresAt: string }>;

const EMPTY: ReservationDraft = { customerId: "", deposit: "", expiresAt: "" };

/**
 * What is typed for a reservation, for each vehicle apart: one vehicle's customer never shows on the next,
 * and coming back to a vehicle finds what was typed, so an unconfirmed attempt can be sent again as it was.
 */
export function useReservationDrafts(vehicleId: string | undefined) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, ReservationDraft>>>({});
  const type = useCallback(
    (id: string, typed: Partial<ReservationDraft>) =>
      setDrafts((before) => ({ ...before, [id]: { ...(before[id] ?? EMPTY), ...typed } })),
    [],
  );
  /** Only for a confirmed reservation. */
  const clear = useCallback((id: string) => setDrafts((before) => ({ ...before, [id]: EMPTY })), []);
  return { draft: (vehicleId && drafts[vehicleId]) || EMPTY, type, clear };
}
