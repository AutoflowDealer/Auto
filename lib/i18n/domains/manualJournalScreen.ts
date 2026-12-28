import { defineBilingualMessages } from "../defineBilingualMessages";

/** SCRUM-1057 part 4 (ADR D8): text of the manual entries: the form, its checks, and asking for, approving or dropping a reversal. */
const messages = defineBilingualMessages({
  ManualJournalMemoRequired: ["Write what this entry corrects.", "اكتب شو بيصحّح هالقيد."],
  ManualJournalDateRequired: ["Choose the date.", "اختار التاريخ."],
  ManualJournalAccountRequired: ["Choose an account.", "اختار الحساب."],
  ManualJournalAmountPositive: ["Enter an amount greater than zero.", "اكتب مبلغ أكبر من صفر."],
  ManualJournalDateHint: [
    "The day the entry belongs to. Its month must still be open.",
    "اليوم اللي بيتبعله القيد. لازم يكون شهره لسا مفتوح.",
  ],
  ManualJournalSearchAccounts: ["Search accounts", "دوّر على حساب"],
  ManualJournalSystemPostedTag: ["The system writes on it", "السيستم بيسجّل عليه"],
  ManualJournalAccountWarning: [
    "The system usually writes on this account by itself. You can still write on it, but your amount shows apart when it is matched, and the system may record the same thing again later.",
    "عادةً السيستم بيسجّل على هالحساب لحاله. بتقدر تكتب عليه، بس مبلغك رح يبيّن لحاله وقت المطابقة، وممكن السيستم يسجّل نفس الإشي مرة ثانية بعدين.",
  ],
  ManualJournalBank: ["Bank account", "الحساب البنكي"],
  ManualJournalSelectBank: ["Choose the bank account", "اختار الحساب البنكي"],
  ManualJournalSearchBanks: ["Search bank accounts", "دوّر على حساب بنكي"],
  ManualJournalBankRequired: ["Choose the bank account for this line.", "اختار الحساب البنكي لهالسطر."],
  ManualJournalBankHint: ["Say which bank account the money moves in.", "حدد بأي حساب بنكي بيتحرك المبلغ."],
  ManualJournalNoBanks: [
    "There is no active bank account. Add one under Bank accounts first.",
    "ما في حساب بنكي شغّال. أضف واحد من الحسابات البنكية أول.",
  ],
  ManualJournalBanksNoAccess: [
    "Your role does not show bank accounts, so you cannot choose one here.",
    "صلاحيتك ما بتبيّن الحسابات البنكية، فما بتقدر تختار واحد هون.",
  ],
  ManualJournalCurrency: ["Currency of the entry", "عملة القيد"],
  ManualJournalMixedCurrency: [
    "These lines use different currencies, so the entry cannot be sent. All its accounts and banks must share one currency.",
    "عملات هالسطور مختلفة، فما بينبعت القيد. لازم كل حساباته وبنوكه يكونوا بنفس العملة.",
  ],
  ManualJournalUnsupportedCurrency: [
    "The system does not know how many decimals this currency has, so the amounts cannot be recorded safely.",
    "السيستم ما بيعرف كم خانة بعد الفاصلة لهالعملة، فما بينفع نسجّل المبالغ بأمان.",
  ],
  ManualJournalAmountInvalid: [
    "Write the amount in digits, for example 1250.500, without commas or signs.",
    "اكتب المبلغ بالأرقام، مثل 1250.500، بدون فواصل أو إشارات.",
  ],
  ManualJournalAmountTooLarge: [
    "This amount, or the total, is too large to record exactly. Split it into more than one entry.",
    "المبلغ أو المجموع أكبر من إنه يتسجّل بالضبط. قسّمه على أكثر من قيد.",
  ],
  ManualJournalAmountPrecision: [
    "This amount has more decimals than its currency allows.",
    "بعد الفاصلة خانات أكثر من اللي بتسمح فيه العملة.",
  ],
  ManualJournalCurrencyDrifted: [
    "The currency of this entry changed from {from} to {to} while you were writing it, so your amounts would now be read in {to}. Check them and confirm them in {to}, or clear them and write them again.",
    "عملة القيد تغيّرت من {from} لـ {to} وإنت بتكتب، فصارت مبالغك تنقرا بعملة {to}. راجعها وأكّدها بعملة {to}، أو امسحها واكتبها من جديد.",
  ],
  ManualJournalCurrencyUndetermined: [
    "The currency of this entry cannot be told right now, so the amounts you wrote in {currency} are locked. Change the lines until one currency fits them all, or clear the amounts.",
    "ما بنقدر نحدد عملة القيد هلأ، فالمبالغ اللي كتبتها بعملة {currency} مقفلة. عدّل السطور لترجع عملة وحدة، أو امسح المبالغ.",
  ],
  ManualJournalCurrencyDriftClear: ["Clear the amounts", "امسح المبالغ"],
  ManualJournalCurrencyDriftConfirm: ["Confirm the amounts in {currency}", "أكّد المبالغ بعملة {currency}"],
  ManualJournalDraftCurrencyNotRecorded: [
    "This cannot be approved. The currency of its amounts was not recorded, so we cannot say how much it is. Reject it and enter it again.",
    "ما بتقدر توافق عليه. انكتب قبل ما نصير نحفظ العملة، فما بنعرف كم المبلغ. ارفضه واكتب واحد جديد.",
  ],
  ManualJournalOrgCurrencyLoading: [
    "Loading the dealership's currency. The currency of the entry is not known yet.",
    "عم نجيب عملة المعرض. لسا ما بنعرف عملة القيد.",
  ],
  ManualJournalOrgCurrencyUnknown: [
    "Your role does not show the dealership's currency, so the currency of the entry is not known. Choose an account that has its own currency, or ask an administrator.",
    "صلاحيتك ما بتبيّن عملة المعرض، فما بنعرف عملة القيد. اختار حساب إله عملة محددة، أو اسأل المسؤول.",
  ],
  ManualJournalRemoveLine: ["Remove line", "شيل السطر"],
  ManualJournalAmount: ["Amount", "المبلغ"],
  ManualJournalBankOnDraft: ["Bank", "البنك"],

  PendingManualJournalReversals: ["Entries to reverse", "قيود مطلوب إرجاعها"],
  NoPendingManualJournalReversals: ["None is waiting among the newest {n} requests.", "ما في طلب ناطر بين آخر {n} طلب."],
  ManualJournalReversalDate: ["The reversal's date", "تاريخ الإرجاع"],
  ManualJournalReversalDateHint: [
    "The entry's own date or later, in a month that is still open.",
    "بتاريخ القيد أو بعده، بشهر لسا مفتوح.",
  ],
  ManualJournalReversalReason: ["Why? (up to 500 characters)", "ليش؟ (لحد 500 حرف)"],
  ManualJournalReversalReasonPlaceholder: ["What was wrong in the entry", "شو كان الغلط بالقيد"],
  ManualJournalReversalReasonRequired: ["Write why, in 1 to 500 characters.", "اكتب ليش، من حرف لـ 500 حرف."],
  ManualJournalReversalDateRequired: ["Choose the reversal's date.", "اختار تاريخ الإرجاع."],
  ManualJournalRequestReversal: ["Ask to reverse it", "اطلب إرجاعه"],
  ManualJournalSubmitReversalRequest: ["Send the request", "ابعث الطلب"],
  ManualJournalReversalRequested: [
    "The request was sent. Another accountant approves it.",
    "انبعت الطلب. محاسب ثاني بيوافق عليه.",
  ],
  ManualJournalReversalApproved: ["The entry was reversed.", "رجع القيد."],
  ManualJournalReversalDismissed: ["The request was dropped. The entry stays in the books.", "انلغى الطلب. القيد ضل بالدفاتر."],
  ManualJournalDismissReversal: ["Leave it as it is", "اتركه مثل ما هو"],
  ManualJournalReversalOwnNotice: [
    "You asked for it, so another accountant approves it.",
    "إنت طلبته، فلازم محاسب ثاني يوافق عليه.",
  ],
  ManualJournalReversalLegacy: [
    "This entry is from before manual entries could be reversed. To correct it, write a new opposite entry.",
    "هالقيد من قبل ما يصير في إرجاع للقيود اليدوية. لتصحّحه، اكتب قيد جديد عكسه.",
  ],
});

export const manualJournalScreenEn = messages.en;
export const manualJournalScreenAr = messages.ar;
