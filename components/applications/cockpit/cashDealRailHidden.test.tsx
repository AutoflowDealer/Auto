/**
 * SCRUM-1099 (decision SCRUM-1099#c26767): a CASH deal's steps leave out the lender stages the server marked
 * NOT_APPLICABLE because the deal is cash (credit decision, appraisal, approved purchase amount, confirm finance company
 * payment). They are not relabelled and not drawn.
 *
 * Rendered from `dealJourney` into the deal page's `DealSteps`, the same derivation the cockpit uses.
 */
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { applyCashDealStages } from "@/convex/utils/dealStageFacts";
import { CASH_RAIL_HIDDEN_STAGE_KEYS } from "./cashDealRail";
import type { DealCockpitData } from "./DealStagePresentation";
import { DealSteps } from "./page/DealSteps";
import { dealJourney } from "./page/dealPageJourney";

const LOCALES = {
  en: dictionaries.en as Record<string, string>,
  ar: dictionaries.ar as Record<string, string>,
} as const;
const LENDER_STAGES = ["CREDIT_DECISION", "APPRAISAL", "APPROVED_PURCHASE", "DISBURSEMENT"] as const;
const LENDER_LABEL_KEYS = ["StageCreditDecision", "StageAppraisal", "StageApprovedPurchase", "StageDisbursement"] as const;

afterEach(cleanup);

/** The financed-cockpit stage order the server emits (`DEAL_STAGE_ORDER`), with the states given. */
function stagesOf(states: Readonly<Record<string, string>>): DealCockpitData["stages"] {
  return ["APPLICATION", "CREDIT_DECISION", "APPRAISAL", "APPROVED_PURCHASE", "DELIVERY_ACTIONS", "DISBURSEMENT", "HANDOVER", "SETTLEMENT"].map(
    (key) => ({ key, state: states[key] ?? "PENDING", authority: LENDER_STAGES.includes(key as never) ? "MIRROR" : "DEALER" }),
  ) as DealCockpitData["stages"];
}

const CASH_LIVE = stagesOf({
  APPLICATION: "COMPLETE",
  CREDIT_DECISION: "NOT_APPLICABLE",
  APPRAISAL: "NOT_APPLICABLE",
  APPROVED_PURCHASE: "NOT_APPLICABLE",
  DELIVERY_ACTIONS: "NOT_APPLICABLE",
  DISBURSEMENT: "NOT_APPLICABLE",
  HANDOVER: "CURRENT",
  SETTLEMENT: "PENDING",
});

function renderSteps(stages: DealCockpitData["stages"], t: (key: string) => string, status = "APPROVED") {
  render(<DealSteps steps={dealJourney({ stages, status } as DealCockpitData)} t={t} />);
  return within(screen.getByTestId("deal-steps")).getAllByRole("listitem");
}

describe("a cash deal's steps draw only what happens", () => {
  test("a cash rail with the four lender stages NOT_APPLICABLE renders none of them, in English and Arabic", () => {
    for (const [locale, dictionary] of Object.entries(LOCALES)) {
      const steps = renderSteps(CASH_LIVE, (key) => dictionary[key] ?? key);
      expect(steps.map((step) => step.getAttribute("data-step")), locale).toEqual(["APPROVAL", "DELIVERY", "CLOSING"]);
      for (const labelKey of LENDER_LABEL_KEYS) {
        expect(dictionary[labelKey], `${locale} ${labelKey}`).toBeTruthy();
        expect(screen.getByTestId("deal-steps").textContent, `${locale} ${labelKey} painted`).not.toContain(dictionary[labelKey]);
      }
      // The step the deal is on is the second of the three.
      expect(steps.findIndex((step) => step.getAttribute("aria-current") === "step"), locale).toBe(1);
      cleanup();
    }
  });

  test("a cash deal still owed after the close has a collection step", () => {
    const owed = CASH_LIVE.map((stage) =>
      stage.key === "HANDOVER" ? { ...stage, state: "COMPLETE" as const }
        : stage.key === "SETTLEMENT" ? { ...stage, state: "CURRENT" as const } : stage,
    );
    const steps = renderSteps(owed, (key) => LOCALES.en[key] ?? key, "CLOSED");
    expect(steps.map((step) => step.getAttribute("data-step"))).toEqual(["APPROVAL", "DELIVERY", "CLOSING", "COLLECTION"]);
  });
});

describe("the painted cash steps (bridge for playwright/visual/cash-deal-rail.visual.spec.ts)", () => {
  test.each(["en", "ar"] as const)("writes the %s cash rail for the visual gate", async (locale) => {
    const dictionary = LOCALES[locale];
    expect(renderSteps(CASH_LIVE, (key) => dictionary[key] ?? key)).toHaveLength(3);
    const directory = process.env.CASH_RAIL_VISUAL_FIXTURE_DIR;
    if (directory) {
      const { mkdirSync, writeFileSync } = await import("node:fs");
      const { resolve } = await import("node:path");
      mkdirSync(directory, { recursive: true });
      writeFileSync(resolve(directory, `cash-rail-${locale}.html`), document.body.innerHTML);
    }
  });
});

describe("the hidden set is the server's cash set", () => {
  test("CASH_RAIL_HIDDEN_STAGE_KEYS equals the stages applyCashDealStages marks NOT_APPLICABLE on a cash deal", () => {
    const complete: Record<string, boolean> = {};
    const notApplicable: Record<string, boolean> = {};
    applyCashDealStages({ cashDeal: true, financierLeg: "NONE", finalizedSaleId: undefined }, false, complete, notApplicable);
    const serverKeys = Object.keys(notApplicable).filter((key) => notApplicable[key]).sort();
    expect(serverKeys).toEqual([...LENDER_STAGES].sort());
    expect([...(CASH_RAIL_HIDDEN_STAGE_KEYS ?? [])].sort()).toEqual(serverKeys);
  });
});
