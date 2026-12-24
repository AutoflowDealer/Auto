import { useEffect, useState } from "react";
import { isLiveStageState, type DealCockpitData } from "../DealStagePresentation";
import { resolveViewedStage, type StageDeepLink } from "../dealStepView";
import { isCashDeal } from "./dealPageJourney";

export type DealSectionKey = "money" | "costs" | "finance" | "car" | "papers" | "log";

export const sectionId = (key: DealSectionKey) => `deal-section-${key}`;
export const sectionButtonId = (key: DealSectionKey) => `deal-section-${key}-button`;
/** The question "who does the finance company pay?", wherever it is drawn. */
export const ROUTE_ID = "deal-settlement-route";

/** The closing checks and the legal invoice: with the financing, or with the costs on a deal that has none. */
export const closingSection = (deal: DealCockpitData): DealSectionKey => (isCashDeal(deal) ? "costs" : "finance");

/** Where a `?stage=` link lands: the section that holds what that stage recorded. */
const STAGE_SECTION: Readonly<Partial<Record<string, DealSectionKey>>> = {
  APPLICATION: "papers",
  CREDIT_DECISION: "papers",
  DELIVERY_ACTIONS: "papers",
  APPRAISAL: "finance",
  APPROVED_PURCHASE: "finance",
  HANDOVER: "costs",
  DISBURSEMENT: "money",
  SALE_AGREED: "car",
};

/** Brings an element into view and gives it focus, once what was just opened is on screen. */
export function reveal(find: () => HTMLElement | null) {
  requestAnimationFrame(() => {
    const target = find();
    if (!target) return;
    const still =
      typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "start" });
    // A panel is not focusable by itself; a heading's button is.
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  });
}

/**
 * Which of the page's closed sections are open. Closing one hides it and never unmounts it, so a half-filled form
 * inside is still there when it opens again.
 */
export function useDealSections(deal: DealCockpitData | null | undefined, stageDeepLink: StageDeepLink | undefined) {
  const [open, setOpen] = useState<ReadonlySet<DealSectionKey>>(new Set());
  const linked = resolveViewedStage(stageDeepLink?.value, deal?.stages ?? []);
  let linkedSection: DealSectionKey | undefined;
  if (deal && linked && !isLiveStageState(linked.state)) {
    linkedSection = linked.key === "SETTLEMENT" ? closingSection(deal) : STAGE_SECTION[linked.key];
  }
  const [followed, setFollowed] = useState<string | null>(null);
  const link = linkedSection ? (stageDeepLink?.value ?? null) : null;
  if (link !== followed) {
    setFollowed(link);
    if (linkedSection) setOpen((all) => new Set(all).add(linkedSection));
  }
  useEffect(() => {
    if (link !== null && linkedSection) reveal(() => document.getElementById(sectionButtonId(linkedSection)));
  }, [link, linkedSection]);

  // A link to the step the deal is on is no link at all: the page already shows it.
  const clearLink = stageDeepLink?.onChange;
  const linksToNow = linked !== undefined && isLiveStageState(linked.state);
  useEffect(() => {
    if (linksToNow) clearLink?.(null);
  }, [linksToNow, clearLink]);

  return {
    isOpen: (key: DealSectionKey) => open.has(key),
    toggle: (key: DealSectionKey) =>
      setOpen((all) => {
        const next = new Set(all);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    /** Opens the section and goes to it, or to one element inside it. */
    goTo: (key: DealSectionKey, elementId?: string) => {
      setOpen((all) => new Set(all).add(key));
      reveal(() => document.getElementById(elementId ?? sectionButtonId(key)) ?? document.getElementById(sectionButtonId(key)));
    },
  };
}
