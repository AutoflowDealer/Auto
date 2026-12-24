import { useEffect, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { isVehicleSavedView, type VehicleSavedView } from "@/components/vehicles/vehicleListView";

function readViews(key: string): VehicleSavedView[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isVehicleSavedView) : [];
  } catch {
    return [];
  }
}

/** The choices of cars a person keeps on this device, per dealership. */
export function useSavedViews(orgId: string, t: (key: string) => string) {
  const key = `autoflow:${orgId}:vehicle-saved-views`;
  const [views, setViews] = useState<readonly VehicleSavedView[]>([]);
  const [activeId, setActiveId] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- This device's storage is readable only in the browser.
    setViews(readViews(key));
  }, [key]);

  function keep(next: readonly VehicleSavedView[]): boolean {
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      toast.error(t("SavedViewsUnavailable"));
      return false;
    }
    setViews(next);
    return true;
  }

  /** The same name again replaces the earlier choice. */
  function save(view: Omit<VehicleSavedView, "id">): boolean {
    const existing = views.find(({ name }) => name.toLowerCase() === view.name.toLowerCase());
    const next = { ...view, id: existing?.id ?? crypto.randomUUID() };
    if (!keep(existing ? views.map((one) => (one.id === existing.id ? next : one)) : [...views, next])) return false;
    setActiveId(next.id);
    toast.success(t("SavedViewSaved"));
    return true;
  }

  function removeActive() {
    if (!keep(views.filter(({ id }) => id !== activeId))) return;
    setActiveId("");
    toast.success(t("SavedViewRemoved"));
  }

  return { views, active: views.find(({ id }) => id === activeId), setActiveId, save, removeActive };
}
