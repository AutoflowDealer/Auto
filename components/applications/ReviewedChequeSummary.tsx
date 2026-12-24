"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatChequeFace, type ReviewableCheque } from "@/lib/reviewedCheque";

/**
 * SCRUM-974: the cheque a window is about to act on, as it will be sent. `null` says there is no open cheque. The
 * face line is left out for a viewer who is not shown the face.
 */
export function ReviewedChequeSummary({
  cheque,
  lead,
  t,
  testId = "reviewed-cheque",
}: Readonly<{ cheque: ReviewableCheque | null; lead: string; t: (key: string) => string; testId?: string }>) {
  const { locale } = useLanguage();
  if (!cheque) {
    return (
      <p className="text-sm" data-testid={testId}>
        {t("NoOpenCheque")}
      </p>
    );
  }
  return (
    <p className="text-sm" data-testid={testId}>
      {lead} <bdi>{cheque.bank}</bdi> <bdi dir="ltr">#{cheque.chequeNumber}</bdi>
      <span className="block">
        {t("Status")}: {t(`CollectionLabel_${cheque.status}`)}
      </span>
      {cheque.face !== "NOT_SHOWN" && (
        <span className="block">
          {t("DisbursementChequeFace")}{" "}
          <bdi>{formatChequeFace(cheque.face, locale) ?? t("DisbursementChequeFaceNotRecorded")}</bdi>
        </span>
      )}
    </p>
  );
}
