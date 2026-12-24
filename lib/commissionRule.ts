// The server's own commission arithmetic and method, for the screens that explain the rule. Same
// client-safe re-export pattern as lib/orgBusinessDay.ts: the single source of truth stays in convex/utils.
export { calculateCommissionFromTiers, type CommissionTier } from "@/convex/utils/commission";
export { effectiveCommissionMode, type CommissionMode } from "@/convex/utils/commissionMode";
