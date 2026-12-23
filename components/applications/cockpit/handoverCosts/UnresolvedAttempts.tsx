import { Button } from "@/components/ui/button";
import type { NewHandoverCost, AddIntent, AddAttempt } from "./types";
import { FEE_TYPE_LABEL } from "./constants";

export function UnresolvedAttempts({
  unresolved,
  money,
  t,
  submittingAny,
  onAcknowledge,
  onRetry,
}: Readonly<{
  /** Attempts whose result never arrived and whose form is no longer open. */
  unresolved: ReadonlyArray<AddAttempt>;
  money: (minor: number, currency: string) => string;
  t: (key: string) => string;
  submittingAny: boolean;
  onAcknowledge: (intentId: string) => void;
  onRetry: (intent: AddIntent, values: NewHandoverCost) => Promise<void>;
}>) {
  return (
    <>
      {unresolved.map((attempt) => (
        <div
          key={attempt.intent.intentId}
          role="status"
          className="space-y-2 text-(--show-amber-text)"
          data-testid="deal-handover-costs-uncertain"
          data-intent={attempt.intent.intentId}
        >
          <p>{t("HandoverCostOutcomeUnknown")}</p>
          <p className="font-medium">
            {t(FEE_TYPE_LABEL[attempt.values.feeType])}
            {" · "}
            <bdi dir="ltr">
              {money(
                attempt.values.actualAmountMinor ??
                  attempt.values.estimatedAmountMinor ??
                  0,
                attempt.intent.currency,
              )}
            </bdi>
            {attempt.values.description && (
              <>
                {" · "}
                <bdi>{attempt.values.description}</bdi>
              </>
            )}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="lg"
              disabled={submittingAny}
              onClick={() => onAcknowledge(attempt.intent.intentId)}
            >
              {t("HandoverCostAcknowledgeChecked")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={submittingAny}
              onClick={() => void onRetry(attempt.intent, attempt.values)}
            >
              {t("RetryHandoverCost")}
            </Button>
          </div>
        </div>
      ))}
    </>
  );
}
