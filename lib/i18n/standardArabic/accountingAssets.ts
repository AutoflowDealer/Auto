import type { accountingAssetsAr } from "../domains/accountingAssets";

export const accountingAssetsStandard: Record<keyof typeof accountingAssetsAr, string> = {
  // The top sentence
  OwnWorth: "قيمة ممتلكات المعرض [{amount}] في دفاترنا.",
  OwnCostAndGone: "ثمن شرائها {cost}، ونقص منه {gone} حتى اليوم.",
  OwnCostNothingGone: "ثمن شرائها {cost}، ولم ينقص منه شيء بعد.",
  OwnTotalLater: "تظهر قيمة الممتلكات كلها بعد [تحميل القائمة كاملة].",
  OwnTotalLaterHow: "توجد ممتلكات أكثر مما يظهر أدناه. اضغط «عرض المزيد» أسفل القائمة.",
  OwnNoneValued: "الممتلكات الباقية لدينا [بلا قيمة مسجّلة] في الدفاتر.",
  OwnAllGone: "كل الممتلكات المسجّلة هنا [خرجت من الدفاتر].",
  OwnLeftOut: "ممتلكات بلا قيمة في الدفاتر، وغير محسوبة هنا: {n}",
  // The list
  OwnUnread: "تعذّر علينا تحميل الممتلكات.",
  OwnNone: "لا توجد ممتلكات مسجّلة",
  OwnNoneHint: "تظهر هنا الرافعات والأثاث وأجهزة الكمبيوتر.",
  OwnGone: "لم تعد لدينا",
  OwnBought: "تاريخ الشراء {day}",
  OwnLeft: "خرجت من الدفاتر {day}",
  OwnOfCost: "من {cost}",
  OwnMonthsLeft: "الأشهر الباقية في الدفاتر: {left} من {life}",
  OwnAtEnd: "لن ينقص من قيمتها شيء آخر",
  OwnLowered: "خُفّضت قيمتها",
  OwnNoValue: "بلا قيمة في الدفاتر",
  // An opened item
  OwnBoughtOn: "تاريخ الشراء",
  OwnPrice: "ثمن الشراء",
  OwnComeOff: "ما نقص منها حتى اليوم",
  OwnWorthNow: "قيمتها الآن",
  OwnWorthThen: "قيمتها عند خروجها",
  OwnWorthAtEnd: "قيمتها في نهاية عمرها",
  OwnLife: "عمرها بالأشهر",
  OwnLastMonth: "آخر شهر نقص من قيمتها",
  OwnLeftOn: "تاريخ خروجها من الدفاتر",
  OwnReceived: "المبلغ المقبوض عنها",
  OwnNothingReceived: "لا شيء",
  OwnNotes: "ملاحظات",
  OwnNotRecorded: "غير مسجّل",
  OwnOldRecord: "سُجّل هذا الغرض قبل أن تحفظ الدفاتر قيمة الممتلكات. وعملة ثمنه غير مسجّلة.",
  OwnNoCurrency: "تعذّر علينا تحديد عملة هذا الغرض، لذا لا تظهر مبالغه.",
  // Its history
  OwnHistory: "ما جرى عليها",
  OwnHistoryUnread: "تعذّر علينا تحميل ما جرى عليها.",
  OwnHistoryNone: "لا يوجد شيء مسجّل عليها بعد.",
  OwnHistoryAll: "عرض الكل ({n})",
  OwnEvent_CAPITALIZE: "شراء",
  OwnEvent_DEPRECIATE: "نقصت حصة الشهر",
  OwnEvent_IMPAIR: "خُفّضت قيمتها",
  OwnEvent_DISPOSE: "خرجت من الدفاتر، والمبلغ المقبوض",
  // What the pilot keeps off
  OwnOff:
    "إضافة غرض جديد، وخفض قيمته، وبيعه، والنقص الشهري في القيمة، كلها متوقفة خلال الفترة التجريبية. إذا اشتريت غرضًا للمعرض، فأخبر المحاسب قبل أن تسجّله مصروفًا.",
};
