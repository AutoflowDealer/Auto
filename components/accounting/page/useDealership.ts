import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS } from "@/lib/permissions";

export type Dealership = Readonly<{
  /** The settings have not answered yet. */
  reading: boolean;
  /** Null while it is read, and for someone who may not read it. */
  currency: string | null;
  timeZone: string | null;
}>;

/**
 * The dealership's own currency and time zone. The server answers null to someone who may not read the settings, which
 * most accountants may not, and also when nothing was set yet. Only then do its defaults hold, and it uses them itself.
 */
export function useDealership(): Dealership {
  const settings = useOrgSettings();
  const { hasPermission } = usePermissions();
  if (!settings && !(settings === null && hasPermission(PERMISSIONS.VIEW_SETTINGS))) {
    return { reading: settings === undefined, currency: null, timeZone: null };
  }
  return { reading: false, currency: settings?.currency || "JOD", timeZone: resolveOrgTimeZone(settings?.timezone) };
}

/** The zone that hours are written in: the dealership's, or that of the person's own device when they may not read it. */
export function zoneShown({ timeZone }: Dealership): string {
  return timeZone ?? resolveOrgTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
}
