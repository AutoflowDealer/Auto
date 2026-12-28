import type { customerReceiptMessages } from "../../domains/sales/customerReceipts";

export const customerReceiptStandard: Partial<Record<keyof typeof customerReceiptMessages.ar, string>> = {
  RetainedCreditApplyElsewhereHint: "افتح الصفقة الأخرى واختر هذا الرصيد هناك. الصفقة الملغاة لا يُعاد فتحها.",
};
