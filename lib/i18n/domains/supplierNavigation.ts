import { defineBilingualMessages } from "../defineBilingualMessages";

/** Where each amount of a supplier's account comes from, and the cars of a supplier. */
const messages = defineBilingualMessages({
  SuppliersRowAP: ["We pay them", "إحنا بندفع إلهم"],
  SuppliersRowAR: ["They pay us", "هم بيدفعوا إلنا"],
  SuppliersRowPayee: ["Paid to", "بتندفع لـ"],
  SuppliersRowPayer: ["Paid by", "بيدفعها"],
  SuppliersRowCreated: ["Recorded", "تسجّلت"],
  SuppliersRowUnknownTime: ["the date is not known", "التاريخ مش معروف"],
  SuppliersRowUnknownParty: ["The name was not kept", "الاسم مش محفوظ"],
  SuppliersRowSourceUnavailable: ["We could not find where it came from", "ما قدرنا نعرف من وين إجت"],
  SuppliersRowSourceVEHICLE: ["Car", "السيارة"],
  SuppliersRowSourceSALE: ["Sale", "البيعة"],
  SuppliersRowSourceAPPLICATION: ["Deal", "الصفقة"],
  SuppliersRowSourceEXPENSE: ["Expense", "المصروف"],
  SuppliersRowSourceOPENING: ["From before the system", "من قبل ما يبلّش النظام"],
  SuppliersRelationshipsTitle: ["Their cars", "سياراتهم"],
  SuppliersRelationshipsSourcedTitle: ["Cars they left with us to sell", "سيارات تركوها عنا للبيع"],
  SuppliersRelationshipsOwnedTitle: ["Cars we bought from them on credit", "سيارات اشتريناها منهم بالدين"],
  SuppliersRelationshipsSourced: ["Theirs until it sells", "إلهم لحد ما تنباع"],
  SuppliersRelationshipsOwned: ["Ours, on credit", "إلنا، بالدين"],
  SuppliersRelationshipsScope: ["Older cars that are not linked to a supplier are not listed here.", "السيارات القديمة اللي مش مربوطة بمورّد مش موجودة هون."],
  SuppliersRelationshipsLoading: ["Loading their cars…", "عم نحمّل سياراتهم…"],
  SuppliersRelationshipsEmpty: ["None.", "ما في."],
  SuppliersRelationshipsIncomplete: ["There may be more cars than these.", "يمكن في سيارات أكثر من هدول."],
  SuppliersRelationshipsMore: ["Show more", "اعرض أكثر"],
  SuppliersRelationshipsError: ["Their cars could not be loaded. Try again.", "ما قدرنا نحمّل سياراتهم. جرّب كمان مرة."],
  ServerError_SUPPLIER_NAVIGATION_UNAVAILABLE: ["The supplier's records could not be loaded. Try again.", "ما قدرنا نحمّل سجلات المورّد. جرّب كمان مرة."],
});

export const supplierNavigationEn = messages.en;
export const supplierNavigationAr = messages.ar;
