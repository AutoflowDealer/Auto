/**
 * Renders the deal page to static HTML for the real-engine visual gate.
 *
 * jsdom has no stylesheet and no layout, so the view tests can assert content and attributes but never paint: whether
 * the `.dark` tokens apply, whether `ms-`/`rtl:` mirror, whether 390px overflows. Those need a browser, and the full
 * Playwright suite needs a built app, Clerk credentials and a provisioned deal to reach this screen. This bridge is
 * the cheap middle: a server-shaped deal rendered through React to markup, with the REAL dictionaries so the Arabic
 * is the Arabic the operator reads. `playwright/visual/deal-cockpit.visual.spec.ts` styles it with the compiled app
 * stylesheet and looks at it.
 *
 * Gated on `DEAL_COCKPIT_VISUAL_FIXTURE=1` so the ordinary suite never writes files, and writes only into the fresh
 * per-run directory the spec names in `DEAL_COCKPIT_VISUAL_FIXTURE_DIR`. The spec sets both and runs this file.
 *
 * The behaviour tests below the generator are not gated: they prove, on the same deal, that what the pictures show
 * also works.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ComponentProps, ReactElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Id } from "@/convex/_generated/dataModel";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { openSections, option } from "./page/__fixtures__/openDealPage";

const language = vi.hoisted(() => ({ locale: "ar" as "ar" | "en" }));

// The static visual fixture has no Convex provider. The view skips its reads when it has no organization action;
// model those skipped reads here.
vi.mock("convex/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("convex/react")>(),
  useQuery: () => undefined,
  useQueries: () => ({}),
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => {
      const table = dictionaries[language.locale] as Record<string, string>;
      return table[key] || (dictionaries.en as Record<string, string>)[key] || key;
    },
    isRtl: language.locale === "ar",
    locale: language.locale,
  }),
}));

vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({
    code: "JOD",
    symbol: "د.أ",
    displayLabel: language.locale === "ar" ? "دينار اردني" : "JOD",
    format: (n: number) => `${n.toLocaleString()} ${language.locale === "ar" ? "دينار اردني" : "JOD"}`,
    formatCompact: (n: number) => String(n),
  }),
}));

vi.mock("@/components/accounting/AccountingTabShared", () => ({
  scaleForCurrency: (code: string) => (code === "USD" ? 2 : 3),
}));

import { DealCockpitView } from "./DealCockpit";
import type { DealCockpitData } from "./DealStagePresentation";
import {
  FINANCING_PLAN,
  custodyWiring,
  financedDeal,
  financedOverview,
  handoverCostsWiring,
  type VisualDeal,
} from "./page/__fixtures__/visualDeal";

type ViewProps = ComponentProps<typeof DealCockpitView>;
type Readiness = NonNullable<ViewProps["closingChecklist"]>["readiness"];
type StageKey = VisualDeal["stages"][number]["key"];
type StageState = VisualDeal["stages"][number]["state"];

const LOCALES = ["en", "ar"] as const;
const words = (locale: "en" | "ar") => dictionaries[locale] as Record<string, string>;

// Mirrors the container's custody formatter: the org currency's short marker, never the long Arabic name.
const custodyMoney = (minor: number, currency: string) =>
  `${(minor / 1_000).toLocaleString()} ${currency === "JOD" && language.locale === "ar" ? "د.أ" : currency}`;

/** The page as the container wires it for someone who may see and do everything. */
function viewProps(deal: VisualDeal, extra: Partial<ViewProps> = {}): ViewProps {
  return {
    orgId: "org_1" as Id<"organizations">,
    deal,
    backHref: "/org_1/deals",
    activeAppraisalProvider: deal.activeAppraisalProvider,
    onRecordSupplierReceipt: async () => {},
    financialOverview: { data: financedOverview(), loading: false },
    custody: custodyWiring(),
    custodyMoney,
    financingPlan: { facts: FINANCING_PLAN, formatMajor: (major, currency) => `${major.toLocaleString()} ${currency}` },
    handoverCosts: handoverCostsWiring(custodyMoney),
    ...extra,
  };
}

/** The deal with some stages moved; the rest are done. */
function moved(changes: Partial<Record<StageKey, Partial<VisualDeal["stages"][number]>>>): VisualDeal {
  const base = financedDeal();
  return {
    ...base,
    stages: base.stages.map((stage) => ({
      ...stage,
      state: "COMPLETE" as StageState,
      blocker: undefined,
      ...changes[stage.key],
    })),
  };
}

const closingStep = () => moved({ SETTLEMENT: { state: "BLOCKED", blocker: "AwaitingSettlement" } });

function blockedReadiness(checks: Array<{ key: string; status: string }>): Readiness {
  return {
    state: "BLOCKED",
    open: true,
    unavailableReason: null,
    unavailableReasonCode: null,
    moneyWithheld: false,
    checks: checks.map((check) => ({ ...check, reason: "blocked", reasonCode: null })),
  } as unknown as Readiness;
}

/**
 * Generation is opted into with exactly `DEAL_COCKPIT_VISUAL_FIXTURE=1`. The output directory is NOT a fixed path:
 * the Playwright gate creates a fresh per-run directory, so a file left behind by an earlier run can never stand in
 * for one this run failed to write. Asked to generate without a directory, the bridge FAILS.
 */
const GENERATE = process.env.DEAL_COCKPIT_VISUAL_FIXTURE === "1";
const OUT_DIR = process.env.DEAL_COCKPIT_VISUAL_FIXTURE_DIR;

function write(file: string, html: string) {
  expect(OUT_DIR, "DEAL_COCKPIT_VISUAL_FIXTURE_DIR must name this run's fresh directory").toBeTruthy();
  const outDir = resolve(OUT_DIR!);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, file), html);
}

describe.skipIf(!GENERATE)("deal cockpit visual fixture", () => {
  test.each(LOCALES)("writes the %s markup", (locale) => {
    language.locale = locale;
    const html = renderToStaticMarkup(
      <DealCockpitView
        {...viewProps(financedDeal(), {
          closingChecklist: {
            // SCRUM-407: the automatic readiness, in every status it can show.
            readiness: {
              state: "BLOCKED",
              open: true,
              unavailableReason: null,
              unavailableReasonCode: null,
              moneyWithheld: false,
              checks: [
                { key: "REMITTANCE_KNOWN", status: "READY", reason: null, reasonCode: null },
                { key: "CONFIGURED_FEES_RECORDED", status: "READY", reason: null, reasonCode: null },
                { key: "CUSTODY_ON_LEDGER", status: "READY", reason: null, reasonCode: null },
                {
                  key: "CUSTODY_SETTLED",
                  status: "BLOCKED",
                  reason: "A custody record on this deal is still open. Settle what that person holds or is owed before finalizing.",
                  // SCRUM-414: coded reasons render the localized text, not the English diagnostic.
                  reasonCode: "CUSTODY_OPEN",
                },
                {
                  key: "COSTS_CLOSABLE",
                  status: "BLOCKED",
                  reason: "1 cost(s) on this deal have no actual amount recorded. Estimates may be used to run the deal, but not to close it.",
                  reasonCode: "COSTS_AWAITING_ACTUAL",
                  reasonParams: { count: 1 },
                },
                { key: "FIRST_PAYMENT_RECORDED", status: "READY", reason: null, reasonCode: null },
                { key: "LEGAL_INVOICE_RECORDED", status: "READY", reason: null, reasonCode: null },
              ],
            },
            legalInvoice: {
              recorded: { amountMinor: 20_000_000, number: "INV-2026-0142", date: Date.UTC(2026, 8, 20), issuedTo: "FINANCE_COMPANY" },
              onRecord: () => {},
            },
          },
        })}
      />
    );
    // Not an empty render: the header, the steps, the step's panel, the money strip and every record section.
    for (const testId of [
      "deal-header", "deal-steps", "deal-next-step", "deal-money-cells", "deal-section-money", "deal-section-costs",
      "deal-section-finance", "deal-section-car", "deal-section-papers", "deal-section-log", "deal-financial-overview",
      "deal-cost-basis", "deal-preparation", "deal-custody", "deal-closing-checklist", "deal-handover-expected-0",
      "deal-handover-expected-1",
    ]) {
      expect(html, testId).toContain(`data-testid="${testId}"`);
    }
    write(`deal-cockpit-${locale}.html`, html);
  });

  // S414-R2-SKEW-1: the closing step when the readiness read failed. The panel says so and the close is withheld with
  // its own reason, painted so the reason's wrap and tone are judged in both directions.
  test.each(LOCALES)("writes the %s markup with readiness unreadable", (locale) => {
    language.locale = locale;
    const html = renderToStaticMarkup(
      <DealCockpitView
        {...viewProps(closingStep(), {
          closingChecklist: { readiness: undefined, serviceUnavailable: true },
          workflowAction: {
            stageKey: "SETTLEMENT",
            actionKey: "FinalizeDealAction",
            onStart: () => {},
            unavailableReasonKey: "FinalizeWaitsForReadiness",
          },
        })}
      />
    );
    expect(html).toContain('data-testid="deal-next-step"');
    expect(html).toContain('data-testid="closing-readiness-service-unavailable"');
    write(`deal-cockpit-${locale}-readiness-unreadable.html`, html);
  });

  // S414-R3-1: a custom closer who may close but not read the finance application: no readiness panel, and the close
  // withheld with the reason naming the missing access.
  test.each(LOCALES)("writes the %s markup with no readiness access", (locale) => {
    language.locale = locale;
    const html = renderToStaticMarkup(
      <DealCockpitView
        {...viewProps(closingStep(), {
          workflowAction: {
            stageKey: "SETTLEMENT",
            actionKey: "FinalizeDealAction",
            onStart: () => {},
            unavailableReasonKey: "FinalizeNeedsReadinessAccess",
          },
        })}
      />
    );
    expect(html).toContain('data-testid="deal-next-step"');
    expect(html).not.toContain('data-testid="closing-readiness-service-unavailable"');
    write(`deal-cockpit-${locale}-readiness-access.html`, html);
  });

  // SCRUM-435: the transfer step while the dealership still owes the finance company the customer's deposit and its
  // own contribution. `due` offers the recording; `unsettled` offers nothing and names the accountant.
  test.each(LOCALES.flatMap((locale) => (["due", "unsettled"] as const).map((variant) => [locale, variant] as const)))(
    "writes the %s markup for the forward step %s",
    (locale, variant) => {
      language.locale = locale;
      const deal: VisualDeal = {
        ...moved({
          DISBURSEMENT: {
            state: "BLOCKED",
            blocker: variant === "due" ? "AwaitingForwardToFinanceCompany" : "ForwardNotSettled",
            authority: "DEALER",
          },
          SETTLEMENT: { state: "PENDING" },
        }),
        status: "CLOSED",
        forward: {
          planV2: true,
          applies: true,
          state: variant === "due" ? "DUE" : "POSTING_PENDING",
          returnedExceptionOpen: false,
          onBooksForwardId: null,
          transferConfirmed: false,
          mayRecord: true,
          mayCancelFinalized: true,
        },
      };
      const html = renderToStaticMarkup(
        <DealCockpitView
          {...viewProps(deal, {
            workflowAction: {
              stageKey: "DISBURSEMENT",
              actionKey: "RecordForwardToFinanceCompany",
              onStart: () => {},
              unavailableReasonKey: variant === "due" ? undefined : "ForwardNotSettledReason",
            },
          })}
        />
      );
      expect(html).toContain('data-testid="deal-next-step"');
      write(`deal-cockpit-${locale}-forward-${variant}.html`, html);
    }
  );

  // SCRUM-417 UX5: a step just recorded, live on Documents. Static markup, so the recorded line is handed in as the
  // container would hand it once the read model reflected the step.
  test.each(LOCALES)("writes the %s markup for UX5 recorded", (locale) => {
    language.locale = locale;
    const html = renderToStaticMarkup(
      <DealCockpitView
        {...viewProps(financedDeal(), {
          stageDeepLink: { value: null, onChange: () => {} },
          recordedFeedback: { recorded: { isDocumentAction: false }, track: async (run) => run(), onDismiss: () => {} },
        })}
      />
    );
    expect(html).toContain('data-testid="deal-recorded-feedback"');
    write(`deal-cockpit-${locale}-ux5-recorded.html`, html);
  });
});

/** The stubbed `scrollIntoView` is put back so no other test in the worker inherits it. */
const originalScrollIntoView = Element.prototype.scrollIntoView;
afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = originalScrollIntoView;
  language.locale = "en";
});

function show(element: ReactElement) {
  Element.prototype.scrollIntoView = vi.fn();
  return render(element);
}

const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
const sectionButton = (key: string) => document.getElementById(`deal-section-${key}-button`)!;

describe("closing-readiness rows are destinations", () => {
  function renderChecks(checks: Array<{ key: string; status: string }>, extra: Partial<ViewProps> = {}) {
    language.locale = "en";
    show(
      <DealCockpitView
        {...viewProps(financedDeal(), { closingChecklist: { readiness: blockedReadiness(checks) }, ...extra })}
      />
    );
    // Only the section holding the checks is opened: where a row leads must open by itself.
    openSections("finance");
  }

  test.each([
    ["CUSTODY_SETTLED", "deal-custody"],
    ["HANDOVER_COSTS_PAID", "deal-handover-costs"],
  ])("a blocked %s check opens the closed section, then scrolls to and focuses %s", async (check, testId) => {
    renderChecks([{ key: check, status: "BLOCKED" }]);
    expect(sectionButton("costs").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByTestId(`closing-check-go-${check}`));
    expect(sectionButton("costs").getAttribute("aria-expanded")).toBe("true");
    await nextFrame();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByTestId(testId));
  });

  test("a blocked legal-invoice check opens the existing record dialog", () => {
    const onRecord = vi.fn();
    renderChecks([], {
      closingChecklist: {
        readiness: blockedReadiness([{ key: "LEGAL_INVOICE_RECORDED", status: "BLOCKED" }]),
        legalInvoice: { onRecord },
      },
    });
    fireEvent.click(screen.getByTestId("closing-check-go-LEGAL_INVOICE_RECORDED"));
    expect(onRecord).toHaveBeenCalledTimes(1);
  });

  test("CONTROL -- no panel to open, no link: the reason stays, and checks with no home get none", () => {
    const keys = ["CUSTODY_SETTLED", "COSTS_CLOSABLE", "LEGAL_INVOICE_RECORDED", "REMITTANCE_KNOWN", "FIRST_PAYMENT_RECORDED"];
    renderChecks(keys.map((key) => ({ key, status: "BLOCKED" })), {
      custody: undefined,
      custodyMoney: undefined,
      handoverCosts: undefined,
    });
    for (const key of keys) {
      expect(screen.queryByTestId(`closing-check-go-${key}`)).toBeNull();
      expect(screen.getByTestId(`closing-check-${key}`)).toBeTruthy();
    }
  });

  test("CONTROL -- a satisfied check offers no link even with the panel present", () => {
    renderChecks([{ key: "CUSTODY_SETTLED", status: "READY" }]);
    expect(screen.queryByTestId("closing-check-go-CUSTODY_SETTLED")).toBeNull();
  });
});

/** A panel's money-command state is component-local: losing it would forget an attempt whose outcome may be unknown. */
describe("what is half done survives a closed section and a change of step", () => {
  const page = (live: "HANDOVER" | "SETTLEMENT", extra: Partial<ViewProps> = {}) => {
    const deal = moved(
      live === "HANDOVER"
        ? { HANDOVER: { state: "CURRENT" }, SETTLEMENT: { state: "PENDING" } }
        : { SETTLEMENT: { state: "BLOCKED", blocker: "AwaitingSettlement" } }
    );
    return <DealCockpitView {...viewProps(deal, extra)} />;
  };

  test.each([
    ["HANDOVER", "SETTLEMENT"],
    ["SETTLEMENT", "HANDOVER"],
  ] as const)("a stage change %s -> %s keeps an open add-cost form and its intent", (from, to) => {
    language.locale = "en";
    const { rerender } = show(page(from));
    openSections("costs");
    const panel = screen.getByTestId("deal-handover-costs");
    fireEvent.click(within(panel).getByRole("button", { name: words("en").AddHandoverCost }));
    const form = screen.getByTestId("deal-handover-cost-add");
    const intent = form.getAttribute("data-intent");
    expect(intent).toBeTruthy();

    rerender(page(to));
    fireEvent.click(sectionButton("costs"));
    fireEvent.click(sectionButton("costs"));

    expect(screen.getByTestId("deal-handover-costs")).toBe(panel);
    expect(screen.getByTestId("deal-handover-cost-add")).toBe(form);
    expect(form.getAttribute("data-intent")).toBe(intent);
  });

  test("an open custody dialog stays open across a change of step", () => {
    language.locale = "en";
    const { rerender } = show(page("HANDOVER"));
    openSections("costs");
    fireEvent.click(
      within(screen.getByTestId("deal-custody")).getByRole("button", { name: words("en").CustodyRecordReturn })
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    rerender(page("SETTLEMENT"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("an upload in flight keeps its state when the section is closed and the step changes", () => {
    language.locale = "en";
    const documents: ViewProps["documents"] = {
      items: [{ _id: "d1", ruleId: "r1", ruleName: "National ID copy", status: "MISSING", fileUrl: null }],
      canUpload: true,
      canVerify: false,
      uploadingRuleIds: new Set(["r1"]),
      onUpload: () => {},
      onVerify: () => {},
    };
    const { rerender } = show(page("HANDOVER", { documents }));
    openSections("papers");
    const panel = screen.getByTestId("deal-documents");
    fireEvent.click(sectionButton("papers"));
    rerender(page("SETTLEMENT", { documents }));
    openSections("papers");
    expect(screen.getByTestId("deal-documents")).toBe(panel);
    expect((document.getElementById("deal-doc-file-d1") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("guards the old page held", () => {
  test("a financed-kind sale with no application shows where the sale is, with its money still to collect", () => {
    language.locale = "en";
    const deal = {
      ...financedDeal(),
      applicationId: null,
      saleId: "sale_7731",
      dealRef: "sale_7731",
      status: "PENDING",
      stages: [
        { key: "SALE_AGREED", state: "COMPLETE", authority: "DEALER" },
        { key: "HANDOVER", state: "CURRENT", authority: "DEALER" },
        { key: "SETTLEMENT", state: "PENDING", authority: "DEALER" },
      ],
    } as unknown as DealCockpitData;
    show(<DealCockpitView {...viewProps(financedDeal())} deal={deal} />);
    const steps = within(screen.getByTestId("deal-steps")).getAllByRole("listitem");
    // Steps are the deal's four places, not the rail's stages. The sale is financed, so collection is one of them.
    expect(steps.map((step) => `${step.getAttribute("data-step")}:${step.getAttribute("data-state")}`)).toEqual([
      "APPROVAL:DONE", "DELIVERY:NOW", "CLOSING:LATER", "COLLECTION:LATER",
    ]);
  });

  // R2 L4 / R3-B: a waiting deposit request stops the close, and the words name what is true for every viewer.
  test.each(LOCALES)("%s: a waiting deposit request offers no close, in role-neutral words", (locale) => {
    const text = words(locale).FinalizeNeedsPendingDepositRequestResolved;
    expect(text).toBeTruthy();
    expect(text.toLowerCase()).not.toContain("cancel");
    expect(text.toLowerCase()).not.toContain("then close");
    expect(text).not.toContain("ألغِه");
    expect(text).not.toContain("ثم أغلق");
    language.locale = locale;
    show(
      <DealCockpitView
        {...viewProps(closingStep(), {
          workflowAction: {
            stageKey: "SETTLEMENT",
            actionKey: "FinalizeDealAction",
            onStart: () => {},
            unavailableReasonKey: "FinalizeNeedsPendingDepositRequestResolved",
          },
        })}
      />
    );
    expect(screen.getByTestId("deal-next-step").textContent).toContain(text);
    expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
  });

  // R3-A: the server keeps Settlement live on a closed deal while money is owed; there is no close left to offer.
  test("a closed deal whose Settlement is still live offers no close", () => {
    language.locale = "en";
    show(<DealCockpitView {...viewProps({ ...closingStep(), status: "CLOSED" })} />);
    expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
  });

  test("a cleared cheque can still be recorded as returned by the bank, from the options menu", () => {
    language.locale = "en";
    const onOpen = vi.fn();
    const deal: VisualDeal = {
      ...moved({ HANDOVER: { state: "CURRENT" }, SETTLEMENT: { state: "PENDING" } }),
      disbursementReturn: { mayReturn: true, chequeId: "cheque_1" as Id<"postDatedCheques">, lastReturnedChequeId: null },
    };
    show(
      <DealCockpitView
        {...viewProps({ ...deal, forward: { ...deal.forward, transferConfirmed: true } }, {
          chequeReturn: { open: false, submitting: false, onOpen, onClose: () => {}, onConfirm: () => {} },
        })}
      />
    );
    const item = option("deal-cheque-returned-by-bank");
    expect(item.textContent).toContain(words("en").ChequeReturnedByBankAction);
    expect(words("ar").ChequeReturnedByBankAction).toMatch(/[؀-ۿ]/);
    fireEvent.click(item);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
