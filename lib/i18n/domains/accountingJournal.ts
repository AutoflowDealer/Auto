import { defineBilingualMessages } from "../defineBilingualMessages";

/** The pages of the journal and of the manual entries (SCRUM-1207). [Brackets] mark the coloured words of a headline. */
const accountingJournalMessages = defineBilingualMessages({
  // The journal: two lists
  JourShow: ["Which list", "أي قائمة"],
  JourEntries: ["Journal entries", "القيود"],
  JourMoves: ["In and out", "الداخل والطالع"],
  JourManualLink: ["Manual journal entries", "كل القيود اليدوية"],
  JourEntriesUnread: ["We could not load the entries.", "ما قدرنا نجيب القيود."],
  JourFiltersUnread: ["We could not load the periods and the accounts.", "ما قدرنا نجيب الفترات والحسابات."],
  JourMovesUnread: ["We could not load what came in and went out.", "ما قدرنا نجيب الداخل والطالع."],
  JourPeriod: ["Which period", "أي فترة"],
  JourAccount: ["Which account", "أي حساب"],
  JourPickDates: ["Choose the dates", "اختار الأيام"],
  JourFrom: ["From", "من"],
  JourTo: ["To", "إلى"],
  JourCameIn: ["Came in", "دخل"],
  JourWentOut: ["Went out", "طلع"],
  JourNoEntries: ["No entries here", "ما في قيود هون"],
  JourNoMoves: ["Nothing came in or went out", "ما في داخل ولا طالع"],
  JourNoneFiltered: ["Try another period or account.", "جرّب فترة ثانية أو حساب ثاني."],
  JourNoneInDates: ["Try other dates.", "جرّب أيام ثانية."],
  JourNoneYet: ["Every sale, payment and expense shows up here by itself.", "كل بيعة ودفعة ومصروف بيبيّن هون لحاله."],
  JourKeepLooking: ["None so far. There are older entries.", "ما لقينا لهلأ. في قيود أقدم."],
  JourMore: ["Show more", "كمان"],
  JourLoadingMore: ["Loading more", "عم نجيب كمان"],
  JourAllShown: ["That is all of them.", "هاي كلها."],
  JourNoCost: [
    "An entry shows what cars cost us, so only people with that permission see entries. Below is what came in and went out.",
    "القيد بيبيّن كلفة السيارات، فبيشوفه اللي معه هالصلاحية بس. تحت بتلاقي الداخل والطالع.",
  ],
  JourNoCarPurchases: ["Payments for buying cars are not in this list.", "دفعات شراء السيارات مش بهالقائمة."],

  // One entry, opened
  JourLines: ["Debit and credit", "المدين والدائن"],
  JourEntryUnread: ["We could not load this entry.", "ما قدرنا نجيب هالقيد."],
  JourEntryGone: ["This entry is no longer available.", "هالقيد ما عاد موجود."],
  JourUnknownScale: ["No currency was recorded. The number in the books is", "ما في عملة مسجّلة. الرقم بالدفاتر"],
  JourSource: ["Came from", "إجا من"],
  JourStatus: ["Status", "الحالة"],

  // Asking for a posted manual entry to be reversed
  JourAskTitle: ["Ask to reverse entry {number}?", "تطلب إرجاع القيد {number}؟"],
  JourAskNote: [
    "Someone else has to approve. Then an opposite entry is recorded, and this one stays in the history.",
    "لازم شخص ثاني يوافق. بعدها بيتسجّل قيد عكسه، والأول بيضل بالسجل.",
  ],
  JourAskMoved: [
    "This entry changed while the window was open, so nothing was sent. Close the window and look at it again.",
    "القيد تغيّر والشباك مفتوح، فما انبعت إشي. سكّر الشباك وشوفه من جديد.",
  ],

  // Every window that sends
  JourUnchecked: [
    "We could not check whether this changed, so it cannot be sent now.",
    "ما قدرنا نتأكد إذا تغيّر إشي، فما بتقدر تبعثه هلأ.",
  ],

  // The manual entries: the sentence at the top
  ManReading: ["Checking what is waiting", "عم نشوف شو ناطر"],
  ManUnread: ["We could not check what is waiting for a decision.", "ما قدرنا نشوف شو ناطر قرار."],
  ManYourTurn: ["Your turn", "الدور عليك"],
  ManOthersTurn: ["Someone else's turn", "الدور على غيرك"],
  ManSomeonesTurn: ["Waiting for a decision", "ناطر قرار"],
  ManWaiting_one: ["[One entry] is waiting for a decision.", "[قيد واحد] ناطر قرار."],
  ManWaiting_two: ["[Two entries] are waiting for a decision.", "[قيدين] ناطرين قرار."],
  ManWaiting_few: ["[{n} entries] are waiting for a decision.", "[{n} قيود] ناطرة قرار."],
  ManWaiting_other: ["[{n} entries] are waiting for a decision.", "[{n} قيد] ناطرين قرار."],
  ManYours_one: ["[One entry] needs your decision.", "[قيد واحد] ناطر قرارك."],
  ManYours_two: ["[Two entries] need your decision.", "[قيدين] ناطرين قرارك."],
  ManYours_few: ["[{n} entries] need your decision.", "[{n} قيود] ناطرة قرارك."],
  ManYours_other: ["[{n} entries] need your decision.", "[{n} قيد] ناطرين قرارك."],
  ManAtLeast: ["[At least {n} entries] are waiting for a decision.", "[{n} قيد على الأقل] ناطرين قرار."],
  ManYoursNote: [
    "Nothing changes in the books until you approve.",
    "ما بيتغيّر إشي بالدفاتر قبل ما توافق.",
  ],
  ManOthersNote: [
    "What you write, another accountant decides. Nothing changes in the books until then.",
    "اللي بتكتبه إنت، قراره لمحاسب ثاني. وما بيتغيّر إشي بالدفاتر قبل القرار.",
  ],
  ManSomeonesNote: [
    "Nothing changes in the books until they are approved.",
    "ما بيتغيّر إشي بالدفاتر قبل الموافقة.",
  ],
  ManFoundNone: ["We found no entry waiting for a decision.", "ما لقينا قيد ناطر قرار."],
  ManOlder: [
    "We look at the newest {n} requests to reverse an entry. An older one may still be waiting.",
    "بنشوف آخر {n} طلب إرجاع. ممكن يكون في طلب أقدم لسا ناطر.",
  ],
  ManNotYours: ["Manual entries are written and approved by accountants", "القيود اليدوية بيكتبها ويوافق عليها المحاسبين"],
  ManNotYoursNote: [
    "If an amount is recorded wrongly, tell the accountant and they will correct it.",
    "إذا في مبلغ مسجّل غلط، احكي للمحاسب وهو بيصححه.",
  ],
  ManJournalLink: ["See all entries", "شوف كل القيود"],

  // The two lists
  ManDrafts: ["New entries", "قيود جديدة"],
  ManDraftsUnread: ["We could not load the new entries.", "ما قدرنا نجيب القيود الجديدة."],
  ManNoDrafts: ["No new entries are waiting for approval.", "ما في قيود جديدة ناطرة موافقة."],
  ManReversalsUnread: ["We could not load the requests to reverse an entry.", "ما قدرنا نجيب طلبات الإرجاع."],
  ManWroteIt: ["Written by {name}", "كتبه {name}"],
  ManAskedIt: ["Asked for by {name}", "طلبه {name}"],
  ManOnDate: ["for {date}", "بتاريخ {date}"],
  ManNoDate: ["No date", "بدون تاريخ"],
  ManReverseEntry: ["Reverse entry {number}", "إرجاع القيد {number}"],
  ManEntryDate: ["The entry's date", "تاريخ القيد"],
  ManWhy: ["Why", "ليش"],
  ManApprove: ["Approve and record", "وافق وسجّله"],
  ManRefuse: ["Reject", "ارفضه"],
  ManApproveReversal: ["Approve and reverse", "وافق وارجعه"],
  ManOwnDraft: ["You wrote it, so another accountant decides.", "إنت كتبته، فالقرار لمحاسب ثاني."],
  ManCannotNoDate: [
    "This cannot be approved. It was written before dates were required, so we cannot tell its month. Reject it and enter it again.",
    "ما بتقدر توافق عليه. انكتب قبل ما يصير التاريخ ضروري، فما بنعرف لأي شهر. ارفضه واكتب واحد جديد.",
  ],

  // The windows that decide
  ManApproveTitle: ["Approve this entry?", "توافق على القيد؟"],
  ManApproveNote: ["It is recorded in the books on {date}.", "بيتسجّل بالدفاتر بتاريخ {date}."],
  ManRefuseTitle: ["Reject this entry?", "ترفض القيد؟"],
  ManRefuseNote: ["No figure in the books changes.", "ما بيتغيّر أي رقم بالدفاتر."],
  ManRefuseWhy: ["Why?", "ليش؟"],
  ManRefuseWhyHint: ["The reason is kept in the history.", "السبب بيضل محفوظ بالسجل."],
  ManRefuseWhyMissing: ["Write why.", "اكتب ليش."],
  ManReverseTitle: ["Reverse entry {number}?", "ترجّع القيد {number}؟"],
  ManReverseNote: [
    "An opposite entry is recorded on {date}. The first one stays in the history.",
    "بيتسجّل قيد عكسه بتاريخ {date}. القيد الأول بيضل بالسجل.",
  ],
  ManReverse: ["Reverse it", "ارجعه"],
  ManLeaveTitle: ["Leave entry {number} as it is?", "تترك القيد {number} مثل ما هو؟"],
  ManLeaveNote: ["The request is dropped and the entry stays in the books.", "طلب الإرجاع بينلغى، والقيد بيضل بالدفاتر."],
  ManLeaveIt: ["Leave it", "اتركه"],
  ManMoved: [
    "This changed while the window was open, so nothing was sent. Close the window and look at it again.",
    "صار عليه تغيير والشباك مفتوح، فما انبعت إشي. سكّر الشباك وشوفه من جديد.",
  ],
  ManBack: ["Go back", "رجوع"],
  ManApproved: ["The entry was recorded in the books.", "انسجّل القيد بالدفاتر."],
  ManRefused: ["The entry was rejected.", "انرفض القيد."],

  // Writing an entry
  ManWrite: ["Write an entry", "اكتب قيد جديد"],
  ManWriteNote: [
    "The amount moves from one account to another. It is sent only when both sides are equal, and another accountant approves it.",
    "المبلغ بينتقل من حساب لحساب. ما بينبعت إلا إذا الطرفين متساويين، ومحاسب ثاني بيوافق عليه.",
  ],
  ManWriteWhat: ["What are we correcting?", "شو بدنا نصحّح؟"],
  ManWriteWhen: ["On what date?", "بأي تاريخ؟"],
  ManWriteSide: ["Debit or credit", "مدين أو دائن"],
  ManWriteLines: ["From which account to which", "من أي حساب لأي حساب"],
  ManWriteTwoLines: ["An entry needs two lines at least.", "القيد لازم يكون فيه سطرين على الأقل."],
  ManWriteAnotherLine: ["Add another line", "أضف سطر ثاني"],
  ManWriteEven: ["The two sides are equal.", "الطرفين متساويين."],
  ManWriteUneven: ["The two sides are not equal yet.", "الطرفين لسا مش متساويين."],
  ManWriteSend: ["Send for approval", "ابعثه للموافقة"],
  ManWritten: ["The entry was sent. Another accountant approves it.", "انبعت القيد. محاسب ثاني بيوافق عليه."],
  ManWriteUnread: ["We could not load the accounts, so an entry cannot be written now.", "ما قدرنا نجيب الحسابات، فما بينكتب قيد هلأ."],
});

export const accountingJournalEn = accountingJournalMessages.en;
export const accountingJournalAr = accountingJournalMessages.ar;
