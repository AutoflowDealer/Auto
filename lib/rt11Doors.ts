// Client-safe entry point, like lib/permissions.ts: components may not import
// convex/utils (guardrail components-no-convex-utils). The refusal itself stays in the
// mutations; this only lets a screen say in advance that a door is closed.
export { isRt11DoorDisabled } from "@/convex/utils/rt11DoorContainment";
