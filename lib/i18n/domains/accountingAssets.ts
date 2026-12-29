import { defineBilingualMessages } from "../defineBilingualMessages";

/** The page of things we own (SCRUM-1207). [Brackets] mark the coloured words of a headline. */
const accountingAssetsMessages = defineBilingualMessages({
  // The top sentence
  OwnWorth: ["Our equipment is worth [{amount}] in the books.", "أغراض المعرض بتسوى [{amount}] بدفاترنا."],
  OwnWorthKnown: ["What we know the value of is worth [{amount}] in the books.", "الأغراض اللي بنعرف قيمتها بتسوى [{amount}] بدفاترنا."],
  OwnCostAndGone: ["It cost {cost}, and {gone} of that has come off so far.", "ثمنها {cost}، ونزل منه {gone} لليوم."],
  OwnCostNothingGone: ["It cost {cost}, and nothing has come off yet.", "ثمنها {cost}، ولسا ما نزل منه إشي."],
  OwnTotalLater: ["What it is all worth shows once [the whole list is loaded].", "قيمة الأغراض كلها بتبيّن لما [تكمل القائمة]."],
  OwnTotalLaterHow: ["There are more items than the ones below. Press \"Show more\" under the list.", "في أغراض أكثر من اللي تحت. اكبس «كمان» تحت القائمة."],
  OwnNoneValued: ["The books have [no value] for the items we still own.", "الأغراض اللي لسا عنا [ما إلها قيمة] بالدفاتر."],
  OwnAllGone: ["Everything recorded here [has left the books].", "كل الأغراض المسجّلة هون [طلعت من الدفاتر]."],
  OwnLeftOut: ["Items with no book value, not counted here: {n}", "أغراض ما إلها قيمة بالدفاتر، ومش محسوبة هون: {n}"],
  OwnNoneKnown: ["We [cannot tell the value] of the items we still own.", "الأغراض اللي لسا عنا [ما بنقدر نعرف قيمتها]."],
  OwnLeftOutUnknown: ["Items whose value we cannot tell, not counted here: {n}", "أغراض ما بنقدر نعرف قيمتها، ومش محسوبة هون: {n}"],
  // The list
  OwnUnread: ["We could not load the items.", "ما قدرنا نجيب الأغراض."],
  OwnNone: ["Nothing recorded", "ما في أغراض مسجّلة"],
  OwnNoneHint: ["Lifts, furniture and computers appear here.", "الرافعة والأثاث والكمبيوترات بيبيّنوا هون."],
  OwnGone: ["No longer ours", "ما عادت عنا"],
  OwnBought: ["Bought {day}", "اشتريناها {day}"],
  OwnLeft: ["Left the books {day}", "طلعت من الدفاتر {day}"],
  OwnOfCost: ["of {cost}", "من {cost}"],
  OwnMonthsLeft: ["Months left in the books: {left} of {life}", "الأشهر الباقية بالدفاتر: {left} من {life}"],
  OwnAtEnd: ["Nothing more comes off", "ما ضل إشي ينزل منها"],
  OwnLowered: ["Value lowered", "نزّلنا قيمتها"],
  OwnNoValue: ["No book value", "ما إلها قيمة بالدفاتر"],
  OwnValueUnknown: ["Value not known", "قيمتها مش معروفة"],
  OwnCost: ["It cost {cost}", "ثمنها {cost}"],
  // An opened item
  OwnBoughtOn: ["Bought on", "تاريخ الشراء"],
  OwnPrice: ["Purchase price", "ثمن الشراء"],
  OwnComeOff: ["Come off so far", "نزل منها لليوم"],
  OwnWorthNow: ["Worth now", "قيمتها هلأ"],
  OwnWorthThen: ["Worth when it left", "قيمتها لما طلعت"],
  OwnWorthAtEnd: ["Worth at the end of its life", "قيمتها بآخر عمرها"],
  OwnLife: ["Its life, in months", "عمرها بالأشهر"],
  OwnLastMonth: ["Last month that came off", "آخر شهر نزل منها"],
  OwnLeftOn: ["Left the books on", "تاريخ طلوعها من الدفاتر"],
  OwnReceived: ["Received for it", "قبضنا فيها"],
  OwnNothingReceived: ["Nothing", "ولا إشي"],
  OwnNotes: ["Notes", "ملاحظات"],
  OwnNotRecorded: ["Not recorded", "مش مسجّل"],
  OwnOldRecord: [
    "This item was recorded before the books kept the value of equipment. The currency of its price was not recorded.",
    "انسجّلت قبل ما تصير الدفاتر تحفظ قيمة الأغراض. وعملة ثمنها مش مسجّلة.",
  ],
  OwnNoCurrency: ["We cannot read the currency of this item, so its amounts are not shown.", "ما قدرنا نعرف عملتها، عشان هيك مبالغها مش مبيّنة."],
  OwnNoDrop: ["What came off this item was not recorded, so its value is not shown.", "اللي نزل منها مش مسجّل، عشان هيك قيمتها مش مبيّنة."],
  // Its history
  OwnHistory: ["What happened to it", "شو صار عليها"],
  OwnHistoryUnread: ["We could not load what happened to it.", "ما قدرنا نجيب شو صار عليها."],
  OwnHistoryNone: ["Nothing is recorded for it yet.", "لسا ما في إشي مسجّل عليها."],
  OwnHistoryAll: ["Show all {n}", "بيّن الكل ({n})"],
  OwnEvent_CAPITALIZE: ["Bought", "اشتريناها"],
  OwnEvent_DEPRECIATE: ["Its monthly share came off", "نزلت حصة الشهر"],
  OwnEvent_IMPAIR: ["Its value was lowered", "نزّلنا قيمتها"],
  OwnEvent_DISPOSE: ["Left the books, received", "طلعت من الدفاتر، وقبضنا"],
  // What the pilot keeps off
  OwnOff: [
    "Adding an item, lowering its value, selling it and the monthly drop in value are switched off during the pilot. If you buy something for the showroom, tell the accountant before you record it as an expense.",
    "إضافة أغراض جديدة، وتنزيل قيمتها، وبيعها، ونزول القيمة كل شهر، كلهم موقّفين بالفترة التجريبية. إذا اشتريت أغراض للمعرض، خبّر المحاسب قبل ما تسجّلها مصروف.",
  ],
  // Once it is over
  OwnMaybeSaved: [
    "This item may already be saved. Check the list before you send it again.",
    "يمكن تكون انحفظت من قبل. شوف القائمة قبل ما تبعثها كمان مرة.",
  ],
  OwnStartNew: ["Add another item instead", "ضيف أغراض غيرها"],
  OwnAddUnread: [
    "We could not load the showroom's currency, so nothing can be added now. Reload the page to try again.",
    "ما قدرنا نجيب عملة المعرض، عشان هيك ما بتقدر تضيف أغراض هلأ. حمّل الصفحة من جديد وجرّب كمان مرة.",
  ],
});

export const accountingAssetsEn = accountingAssetsMessages.en;
export const accountingAssetsAr = accountingAssetsMessages.ar;
