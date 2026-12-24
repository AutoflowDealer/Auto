import type { LEAD_STAGES } from "@/convex/constants";
export type LeadStage = (typeof LEAD_STAGES)[number];

export function isSocial(source?: string) {
  return source?.startsWith("Instagram") || source?.startsWith("Facebook");
}
