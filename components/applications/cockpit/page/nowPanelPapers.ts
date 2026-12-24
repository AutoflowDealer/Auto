import type { NowPanel, NowPanelInput } from "./buildNowPanel";
import { waitingTurn } from "./dealHandoverAnswer";

export type Main = Pick<NowPanel, "turn" | "title" | "why" | "main" | "second" | "denomination">;

export const checkDidNotFinish = ({ checkAgain, t }: NowPanelInput, title: string): Main => ({
  turn: t("DealPageTurnUnsure"),
  title: t(title),
  why: [t("DealPageHandoverUnknownWhy")],
  main: { label: t("DealPageCheckAgain"), onPress: checkAgain },
});

/**
 * The customer's documents, when the server's answer is about them. The button that does that step comes from the
 * server's `DO`, or from a close it says they still hold, so while the deal waits for its documents and the answer is
 * loading or failed, it is not offered. Nothing on a deal the server does not answer for, or at the handover without an
 * answer: the other step shows.
 */
export function papersStep(input: NowPanelInput): Main | null {
  const { papers, action, open, t } = input;
  switch (papers.kind) {
    case "DO": {
      const own = action?.actionKey === "CompleteDocumentsAction" ? action : undefined;
      // The page knows why this person cannot do it (the server does not look at the read): the other step says so.
      if (own?.unavailableReasonKey !== undefined) return null;
      const onPress = own?.onStart ?? open("papers");
      return {
        turn: t("DealPageTurnYou"),
        title: t("DealPageDo_CompleteDocumentsAction_title"),
        why: [t("DealPageDo_CompleteDocumentsAction_why")],
        main: onPress && { label: t("DealPageDo_CompleteDocumentsAction_do"), onPress },
      };
    }
    case "WAIT":
      return {
        turn: waitingTurn(t, papers.waitingOn),
        title: t(papers.waitingOn === "DOCUMENT_VERIFIER" ? "DealPagePapersToCheckTitle" : "DealPageAt_DELIVERY_ACTIONS"),
        why: [t("DealPageNothingFromYou")],
      };
    case "UNKNOWN":
      return checkDidNotFinish(input, "DealPagePapersUnknownTitle");
    case "CLOSE_HELD": {
      const own = action?.actionKey === "CompleteDocumentsAction" ? action : undefined;
      const onPress = papers.offerPapers && own?.unavailableReasonKey === undefined
        ? own?.onStart ?? open("papers")
        : undefined;
      return {
        turn: waitingTurn(t, papers.waitingOn),
        title: t("DealPageCannotCloseYet"),
        why: [t("DealPageStop_REQUIRED_DOCUMENTS_INCOMPLETE")],
        main: onPress && { label: t("DealPageDo_CompleteDocumentsAction_do"), onPress },
      };
    }
    case "CLOSE_UNKNOWN":
      return checkDidNotFinish(input, "DealPageCloseUnknownTitle");
    case "UNCHECKED":
      // At the handover, `handoverStep` speaks for a missing answer.
      if (input.live?.key !== "DELIVERY_ACTIONS") return null;
      return papers.because === "LOADING"
        ? { turn: t("DealPageTurnChecking"), title: t("DealPageAt_DELIVERY_ACTIONS"), why: [] }
        : checkDidNotFinish(input, "DealPagePapersUnknownTitle");
    case "NOT_COVERED":
      return null;
  }
}
