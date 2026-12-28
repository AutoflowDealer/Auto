import type { marketplaceAr } from "../domains/marketplace";

export const marketplaceStandard: Partial<Record<keyof typeof marketplaceAr, string>> = {
  MarketplaceRequestsDesc: "طلبات سيارات من مشترين وُجِّهت إلى معرضك. يمكنك الرد على أي طلب.",
  MarketplaceRequestsEmpty: "لا توجد طلبات مشترين موجّهة إلى معرضك حتى الآن.",
  MarketplaceKindHaveMatch: "لديّ هذه السيارة نفسها",
  MarketplaceKindHaveSimilar: "لديّ سيارة مشابهة",
  MarketplaceKindCanSource: "يمكنني توفيرها",
  MarketplaceResponseNoteLabel: "ملاحظة تُرسل مع ردك (اختياري)",
  MarketplaceTradeInsEmpty: "لا توجد طلبات استبدال حتى الآن.",
  MarketplaceTradeInOfferSaved: "أُرسل العرض إلى المشتري.",
};
