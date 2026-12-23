import { useEffect, useRef } from "react";
import type { DealCockpitData } from "../DealStagePresentation";
import { nextOutstandingDocument, type RecordedFeedback } from "../recordedFeedback";

/** After an upload or a check, focus goes to the next missing document: once per recorded step, and only when one is left. */
export function useNextDocumentFocus(recorded: RecordedFeedback | null, deal: DealCockpitData | null | undefined) {
  const focusedFor = useRef<RecordedFeedback | null>(null);
  const next =
    recorded?.isDocumentAction && deal ? nextOutstandingDocument(deal.documents, recorded.documentRuleId) : undefined;
  useEffect(() => {
    if (recorded === null || next === undefined || focusedFor.current === recorded) return;
    // Matched by attribute value, not a selector string: a rule id is data.
    const row = Array.from(document.querySelectorAll<HTMLElement>("[data-rule-id]")).find(
      (element) => element.getAttribute("data-rule-id") === next,
    );
    if (!row) return;
    focusedFor.current = recorded;
    row.focus();
  }, [recorded, next]);
}
