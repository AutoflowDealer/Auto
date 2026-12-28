// Client-safe entry point for the permission constants and for the server's rule of
// which role is an owner's. Components import them from here instead of reaching into
// convex/utils (guardrail components-no-convex-utils); the single source of truth
// stays in convex/utils.
export { PERMISSIONS, isSystemOwnerRole } from "@/convex/utils/permissions";
