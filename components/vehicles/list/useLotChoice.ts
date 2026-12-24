import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { readVehicleListLink } from "@/components/vehicles/vehicleListView";
import { NO_FILTERS, type LotFilters } from "./lotView";
import { useSavedViews } from "./useSavedViews";

const LINK_PARTS = ["status", "minAge", "highlightId"] as const;

/** What the link asks for. A link that names one car may name a sold one, so it opens on every car. */
function filtersOfLink(params: Pick<URLSearchParams, "get">): LotFilters {
  if (params.get("highlightId")) return { ...NO_FILTERS, status: "ALL" };
  const { status, minAgeDays } = readVehicleListLink(params);
  // The reader says ALL for a link without a status too. Only one that asks for every car gets the sold ones.
  const everyCar = params.get("status") === "ALL";
  return { ...NO_FILTERS, status: status === "ALL" && !everyCar ? NO_FILTERS.status : status, minAgeDays };
}

/**
 * Which cars this person asked to see: by the link, by hand or by a choice saved earlier. It stands above the
 * part of the page that starts over after a failed read, so another try does not drop what was typed.
 */
export function useLotChoice(orgId: string, t: (key: string) => string) {
  const params = useSearchParams();
  const saved = useSavedViews(orgId, t);
  const [filters, setFilters] = useState<LotFilters>(NO_FILTERS);
  const [linkedTo, setLinkedTo] = useState<string | null>(null);
  // A link can also be followed while the page is open, so it is compared with the last one that was obeyed.
  const [obeyed, setObeyed] = useState<string | null>(null);
  const link = JSON.stringify(LINK_PARTS.map((part) => params.get(part)));
  if (link !== obeyed) {
    setObeyed(link);
    setFilters(filtersOfLink(params));
    setLinkedTo(params.get("highlightId") || null);
    saved.setActiveId("");
  }

  return {
    filters,
    /** The one car a link names, until something else is chosen. */
    linkedTo,
    saved,
    change: (next: Partial<LotFilters>) => {
      setFilters({ ...filters, ...next });
      setLinkedTo(null);
      saved.setActiveId("");
    },
  };
}

export type LotChoice = ReturnType<typeof useLotChoice>;
