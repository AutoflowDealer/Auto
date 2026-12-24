import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";

type ReservationDraft = Readonly<{ customerId: string; deposit: string; expiresAt: string }>;

const EMPTY: ReservationDraft = { customerId: "", deposit: "", expiresAt: "" };

/**
 * What is typed for a reservation, for each vehicle apart: one vehicle's customer never shows on the next,
 * and coming back to a vehicle finds what was typed, so an unconfirmed attempt can be sent again as it was.
 * While the dialog is open, an empty expiry is filled from the org's hold period; it stays editable.
 */
export function useReservationDrafts(vehicleId: string | undefined, open: boolean, holdDays = 3) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, ReservationDraft>>>({});
  const draft = (vehicleId && drafts[vehicleId]) || EMPTY;
  /** Changes the draft of the vehicle on screen. */
  const type = useCallback(
    (typed: Partial<ReservationDraft>) => {
      if (vehicleId) setDrafts((before) => ({ ...before, [vehicleId]: { ...(before[vehicleId] ?? EMPTY), ...typed } }));
    },
    [vehicleId],
  );
  /** Only for a confirmed reservation. Takes the vehicle it was for: another may be on screen by then. */
  const clear = (id: string) => setDrafts((before) => ({ ...before, [id]: EMPTY }));

  useEffect(() => {
    if (!open || draft.expiresAt) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Starts the editable expiry from the organization's settings when the dialog opens.
    type({ expiresAt: format(new Date(Date.now() + holdDays * 24 * 60 * 60 * 1000), "yyyy-MM-dd'T'HH:mm") });
  }, [open, holdDays, draft.expiresAt, type]);

  return { ...draft, type, clear };
}
