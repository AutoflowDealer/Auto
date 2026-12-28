import type { treasuryAr } from "../domains/treasury";

export const treasuryStandard: Partial<Record<keyof typeof treasuryAr, string>> = {
  BankLateOpeningCannotNow: "لا يمكن تسجيله الآن. صحّح الرصيد أو اليوم، أو تأكد من أن الشهر مفتوح.",
};
