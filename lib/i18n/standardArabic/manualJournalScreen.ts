import type { manualJournalScreenAr } from "../domains/manualJournalScreen";

export const manualJournalScreenStandard: Partial<Record<keyof typeof manualJournalScreenAr, string>> = {
  PendingManualJournalReversals: "طلبات عكس بانتظار الموافقة",
  NoPendingManualJournalReversals: "لا توجد طلبات عكس بانتظار الموافقة.",
};
