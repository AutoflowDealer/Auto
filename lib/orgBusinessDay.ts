// Client-safe entry point for the dealership's calendar, like lib/permissions.ts
// for the permission constants: components import it from here instead of
// reaching into convex/utils (guardrail components-no-convex-utils), and the
// single source of truth stays there.
export {
  calendarDateInTimeZone,
  instantSpanOfCalendarDate,
  orgDayCalendarKeyRange,
  resolveOrgTimeZone,
} from "@/convex/utils/orgBusinessDay";
export { dueDayKey } from "@/convex/utils/receivableOwed";
