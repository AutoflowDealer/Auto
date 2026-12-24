import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The page of deals (SCRUM-1249): the open ones by whose turn it is, and the sold cars.
 * A `_one`/`_two`/`_few`/`_other` family is read through `counted`; [brackets] mark the
 * coloured words of a headline. A text ending in "Loaded" is for a list that can still
 * load more: it speaks of what is on the page, never of all deals.
 */
const dealsDeskMessages = defineBilingualMessages({
  DealsNote: ["Every deal, cash or financed, and who has to move next", "كل صفقة، كاش أو تمويل، ومين لازم يتحرك"],
  DealsSoldNote: ["Every recorded sale, last added first", "كل البيوع المسجلة، آخر وحدة انضافت أول"],
  DealsNewSale: ["New sale", "بيع جديد"],
  DealsViews: ["Which deals to show", "شو نعرض"],
  DealsViewOpen: ["Open", "المفتوحة"],
  DealsViewSold: ["Sold", "اللي انباعت"],
  DealsFailed: ["The deals could not be loaded.", "ما قدرنا نجيب الصفقات."],
  DealsSoldFailed: ["The sales could not be loaded.", "ما قدرنا نجيب البيوع."],

  // The headline: a total only when everything was read
  DealsHeadOurs_one: ["[1 deal] needs us.", "[صفقة وحدة] مطلوبة منا."],
  DealsHeadOurs_two: ["[2 deals] need us.", "[صفقتين] مطلوبين منا."],
  DealsHeadOurs_few: ["[{n} deals] need us.", "[{n} صفقات] مطلوبة منا."],
  DealsHeadOurs_other: ["[{n} deals] need us.", "[{n} صفقة] مطلوبة منا."],
  DealsHeadOursLoaded_one: ["Of those shown so far, [1 deal] needs us.", "من اللي ظهر لهسا، [صفقة وحدة] مطلوبة منا."],
  DealsHeadOursLoaded_two: ["Of those shown so far, [2 deals] need us.", "من اللي ظهر لهسا، [صفقتين] مطلوبين منا."],
  DealsHeadOursLoaded_few: ["Of those shown so far, [{n} deals] need us.", "من اللي ظهر لهسا، [{n} صفقات] مطلوبة منا."],
  DealsHeadOursLoaded_other: ["Of those shown so far, [{n} deals] need us.", "من اللي ظهر لهسا، [{n} صفقة] مطلوبة منا."],
  DealsHeadNoneLoaded: ["Of those shown so far, none is marked as needing us.", "من اللي ظهر لهسا، ما في صفقة مبيّن إنها مطلوبة منا."],
  DealsHeadUnsure_one: ["We could not tell where [1 deal] stands.", "في [صفقة وحدة] ما قدرنا نعرف وين وصلت."],
  DealsHeadUnsure_two: ["We could not tell where [2 deals] stand.", "في [صفقتين] ما قدرنا نعرف وين وصلوا."],
  DealsHeadUnsure_few: ["We could not tell where [{n} deals] stand.", "في [{n} صفقات] ما قدرنا نعرف وين وصلت."],
  DealsHeadUnsure_other: ["We could not tell where [{n} deals] stand.", "في [{n} صفقة] ما قدرنا نعرف وين وصلت."],
  DealsHeadNoneOurs: ["Nothing needs us now.", "ما في شي مطلوب منا هلأ."],
  DealsHeadAllClosed: ["No deal is open now.", "ما في صفقات مفتوحة هلأ."],
  DealsOpenCount_one: ["1 open deal", "صفقة مفتوحة وحدة"],
  DealsOpenCount_two: ["2 open deals", "صفقتين مفتوحين"],
  DealsOpenCount_few: ["{n} open deals", "{n} صفقات مفتوحة"],
  DealsOpenCount_other: ["{n} open deals", "{n} صفقة مفتوحة"],
  DealsMayHaveMore: ["Not every deal is shown yet", "لسا ما ظهرت كل الصفقات"],

  // Whose turn
  DealsLaneOurs: ["Needs us", "مطلوبة منا"],
  DealsLaneOthers: ["With others", "عند غيرنا"],
  DealsLaneUnknown: ["Not known", "ما بنعرف"],
  DealsLaneMore: ["and {n} more", "و{n} غيرها"],
  DealsGroupOurs: ["Needs work from us", "بدها شغل منا"],
  DealsGroupOthers: ["Waiting on the finance company or others", "ناطرة شركة التمويل أو غيرها"],
  DealsGroupUnknown: ["We could not tell where it stands", "ما بنعرف وين وصلت"],
  DealsGroupClosed: ["Finished or stopped", "خلصت أو وقفت"],
  DealsClosedSummary: ["{n} completed, rejected or cancelled", "{n} مكتملة أو مرفوضة أو ملغية"],

  // What a row needs
  DealsNeedDeposit: ["A held deposit needs a decision", "في عربون محجوز لازم نقرر شو نعمل فيه"],
  DealsNeedReceipt: ["Waiting for the finance company's payment", "ناطرين دفعة شركة التمويل"],
  DealsNeedHandover: ["Approved: hand over and close", "موافق عليها، باقي التسليم والإغلاق"],
  DealsNeedPapers: ["The papers need completing", "لازم نكمّل الأوراق"],
  DealsNeedCash: ["A cash sale to complete", "بيع كاش لازم نكمّله"],
  DealsNeedSale: ["A financed sale to complete", "بيع تمويل لازم نكمّله"],
  DealsNeedDecision: ["Waiting for the finance company's decision", "ناطرين قرار شركة التمويل"],
  DealsNeedUnknown: ["The records do not say what it needs", "السجل ما بيبيّن شو ناقصها"],
  DealsWithFinancier: ["With the finance company", "عند شركة التمويل"],
  DealsWithNamed: ["With {name}", "عند {name}"],
  DealsSeller: ["Salesperson: {name}", "البائع: {name}"],
  DealsNoSeller: ["No salesperson recorded", "ما في بائع مسجّل"],
  DealsStatusIs: ["Status: {status}", "الحالة: {status}"],

  // Search and filters
  DealsSearchHint: ["Customer, car or deal number", "العميل أو السيارة أو رقم الصفقة"],
  DealsFilterCash: ["Cash", "كاش"],
  DealsFilterFinanced: ["Financed", "تمويل"],
  DealsNoMatch: ["No deal matches.", "ما في صفقة بهالمواصفات."],
  DealsNoMatchLoaded: ["No match among those shown so far. Load more to look further.", "ما لقينا بين اللي ظهر لهسا. حمّل المزيد لندوّر أبعد."],
  DealsEmptyTitle: ["No deals yet.", "ما في صفقات لسا."],
  DealsEmptyHow: [
    "A deal starts from a quote: cash once the sale is recorded, or financed once the application is sent.",
    "الصفقة بتبدأ من عرض السعر: كاش بس ينسجّل البيع، أو تمويل بس ينبعت الطلب.",
  ],
  DealsEmptyLoaded: ["No deal is shown yet, and there is more to load.", "ما ظهرت صفقات لسا، وفي كمان ما تحمّل."],
  DealsShownSoFar: ["{n} shown so far, and there are more", "ظهر {n} لهسا، وفي كمان"],
  DealsShownAll: ["{n} in all", "المجموع {n}"],

  // One row opened
  DealsRowDetails: ["Details", "التفاصيل"],
  DealsDetailStep: ["Current step", "الخطوة هلأ"],
  DealsDetailStatus: ["Status", "الحالة"],
  DealsDetailSeller: ["Salesperson", "البائع"],
  DealsDetailPayment: ["Payment", "الدفع"],
  DealsDetailProfit: ["Net profit", "صافي الربح"],
  DealsDateUpdated: ["Last update", "آخر تحديث"],
  DealsDateCreated: ["Created", "انفتحت"],
  DealsDateSale: ["Sale date", "تاريخ البيع"],
  DealsStepUnknown: ["The step is not stated", "الخطوة مش مبيّنة"],
  DealsPrice: ["Selling price", "سعر البيع"],
  DealsPriceNotRecorded: ["No price recorded", "السعر مش مسجّل"],

  // Sold cars
  SoldLoading: ["Loading the sales", "عم نجيب البيوع"],
  SoldSearch: ["Search sales by customer, car, VIN or salesperson", "دوّر في البيوع بالعميل أو السيارة أو رقم الشاصي أو البائع"],
  SoldSearchHint: ["Customer, car or VIN", "العميل أو السيارة أو رقم الشاصي"],
  SoldStatusFilter: ["Sale status", "حالة البيع"],
  SoldAnyStatus: ["Any status", "كل الحالات"],
  SoldCompleted: ["Completed", "مكتمل"],
  SoldPending: ["Not completed yet", "لسا ما اكتمل"],
  SoldCancelled: ["Cancelled", "ملغي"],
  SoldSort: ["Order", "الترتيب"],
  SoldSortAdded: ["Last added first", "آخر وحدة انضافت أول"],
  SoldSortDateDesc: ["Latest sale date", "أحدث تاريخ بيع"],
  SoldSortDateAsc: ["Earliest sale date", "أقدم تاريخ بيع"],
  SoldSortPriceDesc: ["Highest price", "أعلى سعر"],
  SoldSortPriceAsc: ["Lowest price", "أقل سعر"],
  SoldSortStatusAsc: ["Status: cancelled first", "الحالة: الملغي أول"],
  SoldSortStatusDesc: ["Status: not completed first", "الحالة: اللي لسا ما اكتمل أول"],
  SoldEmpty: ["No sales found.", "ما في بيوع مسجلة."],
  SoldNoMatch: ["No sale matches.", "ما في بيع بهالمواصفات."],
  SoldNoMatchLoaded: ["No match among those shown so far.", "ما لقينا بين اللي ظهر لهسا."],
  SoldEmptyLoaded: ["No sale is shown yet, and there is more to load.", "ما ظهرت بيوع لسا، وفي كمان ما تحمّل."],
  SoldVin: ["VIN", "رقم الشاصي"],
  SoldPrice: ["Price", "السعر"],
  SoldOpenDeal: ["Open the deal", "افتح الصفقة"],
  SoldTrail: ["Sale trail", "قصة البيع"],
  SoldPrint: ["Print the contract", "اطبع العقد"],
  SoldEdit: ["Edit the sale", "عدّل البيع"],
  SoldDelete: ["Delete the sale", "احذف البيع"],
  SoldDeleteTitle: ["Delete this sale record?", "نحذف سجل هالبيع؟"],
  SoldDeleteBody: [
    "The record leaves the lists. It stays stored in the system, but no button brings it back. If you only want to cancel the sale, change its status from the edit button.",
    "السجل بينشال من القوائم. بيضل محفوظ بالنظام، بس ما في زر يرجّعه. إذا بدك بس تلغي البيع، غيّر حالته من زر التعديل.",
  ],
  SoldDeleteConfirm: ["Delete from the lists", "احذفه من القوائم"],
  SoldDeleted: ["The sale was removed from the lists", "انشال البيع من القوائم"],
});

export const dealsDeskEn = dealsDeskMessages.en;
export const dealsDeskAr = dealsDeskMessages.ar;
