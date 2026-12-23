import { render } from "@testing-library/react";
import { vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { isLiveStageState } from "../../DealStagePresentation";
import type { WorkflowAction } from "../../DealWorkflowAction";
import { buildNowPanel, type NowPanelInput } from "../buildNowPanel";
import { DealNowPanel } from "../DealNowPanel";
import { handoverAnswer, papersAnswer } from "../dealHandoverAnswer";
import type { T } from "../dealPageText";
import type { DealDecisionRead } from "../useDealPageDecision";
import { financedDeal, inJod, NOW } from "./testDeals";

export type Language = "en" | "ar";
/** The app's own words. A key nobody wrote shows as the key, as it does in the app. */
export const wordsIn = (language: Language): T => {
  const words: Readonly<Record<string, string>> = dictionaries[language];
  return (key) => words[key] ?? key;
};

export const step = (
  actionKey: string,
  { stageKey = "HANDOVER", ...rest }: Partial<WorkflowAction> = {},
): WorkflowAction => ({
  stageKey,
  actionKey,
  onStart: vi.fn(),
  ...rest,
});

type Changes = Partial<Omit<NowPanelInput, "handover" | "papers" | "t" | "locale">> &
  Readonly<{ decision?: DealDecisionRead; language?: Language }>;

/** The panel from the server's answer to the page: the same chain the page runs, with nothing stubbed. */
export function renderNowPanel({ decision, language = "ar", ...changes }: Changes = {}) {
  const deal = changes.deal ?? financedDeal();
  const panel = buildNowPanel({
    deal,
    live: deal.stages.find(({ state }) => isLiveStageState(state)),
    allComplete: false,
    action: undefined,
    handover: handoverAnswer(decision),
    papers: papersAnswer(decision),
    closing: { asked: false, readiness: undefined, failed: false },
    unwind: undefined,
    deposits: { waiting: false, mayDecide: false },
    documentsActionable: false,
    open: () => vi.fn(),
    route: { onPanel: false },
    costGaps: [],
    checkAgain: vi.fn(),
    profit: "WITHHELD",
    summary: undefined,
    money: inJod,
    now: NOW,
    locale: language,
    t: wordsIn(language),
    ...changes,
  });
  return render(<DealNowPanel panel={panel} t={wordsIn(language)} />);
}
