import type { supportInboxAr } from "../domains/supportInbox";

export const supportInboxStandard: Partial<Record<keyof typeof supportInboxAr, string>> = {
  SupportInboxMessageCount: "الرسائل: {count}",
};
