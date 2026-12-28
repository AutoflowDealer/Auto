import type { settlementErrorMessages } from "../../domains/sales/settlementErrors";

export const settlementErrorsStandard: Partial<Record<keyof typeof settlementErrorMessages.ar, string>> = {
  ServerError_CHEQUE_CLEAR_BANK_INVALID: "اختر حسابًا مصرفيًا نشطًا بعملة هذه المؤسسة لتحصيل الشيك. لم يتم تغيير أي شيء.",
};
