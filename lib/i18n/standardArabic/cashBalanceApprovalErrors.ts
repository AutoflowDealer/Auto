import type { cashBalanceApprovalErrorsAr } from "../domains/cashBalanceApprovalErrors";

export const cashBalanceApprovalErrorsStandard: Partial<Record<keyof typeof cashBalanceApprovalErrorsAr, string>> = {
  ServerError_QUOTE_HAS_LIVE_DEAL: "على هذا العرض صفقة أو عملية بيع، لذلك لا يمكن إغلاقه. لم يتغيّر أي شيء.",
};
