import { defineBilingualMessages } from "../defineBilingualMessages";

/** The page of the cash box and the banks (SCRUM-1207). [Brackets] mark the coloured words of a headline. */
const accountingCashMessages = defineBilingualMessages({
  CashPageTitle: ["Cash and banks", "الصندوق والبنوك"],
  CashPageNote: ["Where the dealership's money is now", "وين فلوس المعرض هلأ"],
  CashPageAdd: ["Add a bank account", "ضيف حساب بنك"],

  // The sentence at the top
  CashPageReading: ["Checking where the money is", "عم نشوف وين الفلوس"],
  CashPageUnread: ["We could not check the balances.", "ما قدرنا نشوف الأرصدة."],
  CashPageMostBox: ["We have {amount}, and most of it is [in the box, not the bank].", "معنا {amount}، وأغلبها [بالصندوق مش بالبنك]."],
  CashPageMostBank: ["We have {amount}, and most of it is [in the bank].", "معنا {amount}، وأغلبها [بالبنك]."],
  CashPageAllBox: ["We have {amount}, and all of it is [in the box, not the bank].", "معنا {amount}، وكلها [بالصندوق مش بالبنك]."],
  CashPageAllBank: ["We have {amount}, and all of it is [in the bank].", "معنا {amount}، وكلها [بالبنك]."],
  CashPageHave: ["We have [{amount}].", "معنا [{amount}]."],
  CashPageBooks: ["Our books show [{amount}].", "دفاترنا مبيّنة [{amount}]."],
  CashPageWithout: ["Our books show [{amount}], without {names}.", "دفاترنا مبيّنة [{amount}]، بدون {names}."],
  CashPageBanksOnly: ["Our books show [{amount}] in the banks.", "دفاترنا مبيّنة [{amount}] بالبنوك."],
  CashPageBanksWithout: ["Our books show [{amount}] in the banks, without {names}.", "دفاترنا مبيّنة [{amount}] بالبنوك، بدون {names}."],
  CashPageBanksOnlyNote: ["The cash in the box is not part of this figure.", "الكاش اللي بالصندوق مش داخل بهالرقم."],
  CashPageNoSum: ["We could not check [the total].", "ما قدرنا نتأكد من [المجموع]."],
  CashPageNoSumNote: ["Each balance below is right. Only their sum is missing.", "كل رصيد تحت مزبوط. بس المجموع ناقص."],
  CashPageStart: ["Add [the dealership's bank account].", "ضيف [حساب البنك تبع المعرض]."],
  CashPageStartTurn: ["Start here", "ابدأ من هون"],
  CashPageStartNote: [
    "Then you can move cash into the bank and match its statement.",
    "بعدها بتقدر تحوّل من الصندوق للبنك، وتطابق كشف البنك.",
  ],
  CashPageNoBank: ["No bank account has been added yet.", "ما في حساب بنك مضاف لسا."],
  CashPageMove: ["Move money between the box and the banks", "حوّل بين الصندوق والبنوك"],

  // Each place
  CashPageBox: ["The cash box", "الصندوق"],
  CashPageBoxIn: ["The cash box, {currency}", "الصندوق، {currency}"],
  CashPageBoxSmall: ["Cash at the dealership", "كاش بالمعرض"],
  CashPageBanks: ["The bank accounts", "حسابات البنوك"],
  CashPageBoxNotToday: ["Not counted today yet", "ما انعدّ اليوم لسا"],
  CashPageBoxToday: ["Counted today", "انعدّ اليوم"],
  CashPageBoxWaiting: ["Counted, waiting for approval", "انعدّ، وناطر الموافقة"],
  CashPageUnsure: ["Could not check", "ما قدرنا نتأكد"],
  CashPageUnknown: ["Not known", "مش معروف"],
  CashPageNotShown: ["Not shown here", "مش مبيّن هون"],
  CashPageStopped: ["Stopped", "موقوف"],
  CashPageTarget: ["Statements are matched here", "كشف البنك بينطابق عليه"],
  CashPageTotal: ["Total", "المجموع"],
  CashPageTotalAll: ["The box and the banks", "الصندوق والبنوك"],
  CashPageTotalBanks: ["The banks", "البنوك"],
  CashPageTotalWithout: ["Without {names}", "بدون {names}"],

  // Inside a bank
  CashPageWhyMissing: [
    "Some bank movements are not linked to an account, so we do not show a balance that may be wrong.",
    "في حركات بنك مش مربوطة بحساب، فما بنعرض رصيد ممكن يكون غلط.",
  ],
  CashPageWhyOld: [
    "The older movements for this bank are not complete, so we do not show a balance that may be wrong.",
    "سجل الحركات القديمة لهالبنك مش كامل، فما بنعرض رصيد ممكن يكون غلط.",
  ],
  CashPageWhyUnread: ["We could not read this balance.", "ما قدرنا نقرأ هالرصيد."],
  CashPageStated: ["Balance written when it was added", "الرصيد اللي انكتب لما انضاف"],
  CashPageStatedOn: ["{amount} on {day}", "{amount} يوم {day}"],
  CashPageBank: ["Bank", "البنك"],
  CashPageNumber: ["Account number", "رقم الحساب"],
  CashPageIban: ["IBAN", "IBAN"],
  CashPageCurrency: ["Currency", "العملة"],
  CashPageMatched: ["Statements are matched here", "كشف البنك بينطابق عليه"],
  CashPageYes: ["Yes", "آه"],
  CashPageNo: ["No", "لأ"],
  CashPageDetailsUnread: ["We could not read this account's details.", "ما قدرنا نقرأ تفاصيل هالحساب."],
  CashPageDetailsReading: ["Reading the account's details", "عم نقرأ تفاصيل الحساب"],
  CashPageStoppedNote: [
    "This account was stopped. It is shown because its movements still count.",
    "هالحساب موقوف، ومبيّن لأنه حركاته لسا محسوبة.",
  ],
  CashPageMatch: ["Match the statement", "طابق الكشف"],
  CashPageSeeMatch: ["See the statement", "شوف الكشف"],
  CashPageSetTarget: ["Match statements here", "خلّي المطابقة عليه"],
  CashPageStop: ["Stop using it", "وقّف الحساب"],

  // Transfers
  CashPageTransfers: ["Transfers between the box and the banks", "التحويلات بين الصندوق والبنوك"],
  CashPageFromTo: ["From {from} to {to}", "من {from} إلى {to}"],
  CashPageTransfersReading: ["Reading the transfers", "عم نقرأ التحويلات"],
  CashPageTransfersUnread: ["We could not read the transfers.", "ما قدرنا نقرأ التحويلات."],
  CashPageTransfersNone: ["No transfer has been recorded yet.", "ما في تحويل مسجّل لسا."],
  CashPageTransfersNoMore: ["There is nothing older.", "ما في أقدم من هيك."],
  CashPageUndone: ["Undone", "انرجع"],
  CashPageReference: ["Reference", "المرجع"],
  CashPageUndo: ["This is wrong, undo it", "التحويل غلط، ارجعه"],

  // The first day
  CashPageFirst: ["First-day balances", "أرصدة أول يوم"],
  CashPageFirstHint: ["What we recorded against what was written for each bank", "اللي سجّلناه مقابل اللي انكتب لكل بنك"],
  CashPageFirstDiffers: ["There is a difference", "في فرق"],
  CashPageFirstReading: ["Comparing the first-day balances", "عم نقارن أرصدة أول يوم"],
  CashPageFirstUnread: ["We could not compare the first-day balances.", "ما قدرنا نقارن أرصدة أول يوم."],

  // A bank whose first balance is not in the books
  CashPageLateTurn: ["Needed from the owner", "مطلوب من صاحب المعرض"],
  CashPageLate: ["The opening balance of {bank} [is not recorded].", "رصيد أول يوم لحساب {bank} [مش مسجّل]."],
  CashPageLateNote: [
    "Its written balance is {amount} on {day}. Until it is recorded, the books do not count it.",
    "رصيده المكتوب {amount} يوم {day}. لحد ما يتسجّل، الدفاتر ما بتحسبه.",
  ],
  CashPageLateDo: ["Record the {amount}", "سجّل {amount}"],
  CashPageLateUnread: [
    "We could not check whether a bank is still missing its opening balance.",
    "ما قدرنا نعرف إذا في بنك ناقصه رصيد أول يوم.",
  ],

  // Windows
  CashPageMoved: ["This changed while the window was open. Close it and look again.", "تغيّر هالشي والشباك مفتوح. سكّره وشوف من جديد."],
  CashPageUndoTitle: ["Undo the transfer", "ارجع التحويل"],
  CashPageUndoNote: [
    "{amount} goes back from {to} to {from}. The old transfer stays in the history.",
    "{amount} بترجع من {to} إلى {from}، والتحويل القديم بيضل بالسجل.",
  ],
  CashPageUndoWhen: ["On what date?", "بأي تاريخ يرجع؟"],
  CashPageUndoRange: ["Between the transfer date and today.", "من يوم التحويل لليوم."],
  CashPageUndoWhy: ["Why?", "ليش؟"],
  CashPageUndoDo: ["Undo it", "ارجعه"],
  CashPageNeedWhy: ["Write the reason.", "اكتب السبب."],
  CashPageLongWhy: ["Keep it under 500 characters.", "خلّيه أقل من 500 حرف."],
  CashPageTargetTitle: ["Match statements on {bank}?", "تخلّي المطابقة على {bank}؟"],
  CashPageTargetNote: [
    "Matching works on one account at a time. The lines already matched on another account are kept.",
    "المطابقة بتمشي على حساب واحد بكل مرة. السطور اللي طابقتها على حساب ثاني بتضل محفوظة.",
  ],
  CashPageTargetDo: ["Switch to it", "خلّيها عليه"],
  CashPageStopTitle: ["Stop using {bank}?", "توقّف حساب {bank}؟"],
  CashPageStopNote: [
    "Its history stays. It no longer appears for new payments or transfers, and it cannot be started again from here.",
    "حركاته بتضل. بس ما بيبيّن لما تسجّل دفعة أو تحويل جديد، وما بتقدر ترجّعه من هون.",
  ],
  CashPageStopTarget: [
    "Statements are matched on this account. After stopping it, choose another account for matching.",
    "كشف البنك بينطابق على هالحساب. بعد ما توقّفه، اختار حساب ثاني للمطابقة.",
  ],
  CashPageStopDo: ["Stop using it", "وقّفه"],
  CashPageLateTitle: ["Record the opening balance of {bank}", "سجّل رصيد أول يوم لحساب {bank}"],
  CashPageLateAsk: [
    "The balance of {bank} goes up by {amount} from {day}. It does not count as profit.",
    "رصيد {bank} بيزيد {amount} من يوم {day}. ما بينحسب ربح.",
  ],
  CashPageLateAskLess: [
    "The balance of {bank} goes down by {amount} from {day}. It does not count as a loss.",
    "رصيد {bank} بينقص {amount} من يوم {day}. ما بينحسب خسارة.",
  ],
  CashPageLateOnce: [
    "It is recorded once for each bank and cannot be undone. Until its source is known, it stays in the account of opening differences (1900).",
    "بيتسجّل مرة وحدة لكل بنك، وما بينرجع عنه. ولحد ما ينعرف مصدره، بيضل بحساب فروقات الافتتاح (1900).",
  ],

  // Adding a bank
  CashPageName: ["Account name", "اسم الحساب"],
  CashPageNameHint: ["For example: main account", "مثلاً: حساب المعرض"],
  CashPageNeedName: ["Write a name for the account.", "اكتب اسم للحساب."],
  CashPageNeedCurrency: ["Write the three letters of its currency, such as JOD.", "اكتب عملة الحساب بثلاث حروف، مثل JOD."],
  CashPageReadsCurrency: ["Reading the dealership's currency", "عم نقرأ عملة المعرض"],
  CashPageNoCurrency: [
    "We could not read the dealership's currency. Write the currency of this account.",
    "ما قدرنا نقرأ عملة المعرض. اكتب عملة هالحساب.",
  ],
  // Also in the window that opens the box.
  CashPageCurrencyChanged: [
    "The dealership's currency was {before} when you wrote the amount, and it is {now} now. Nothing was sent. Check the amount, then press again.",
    "عملة المعرض كانت {before} لما كتبت المبلغ، وهلأ صارت {now}. ما انبعت إشي. راجع المبلغ واضغط كمان مرة.",
  ],
  CashPageStatement: ["Balance on the last statement", "الرصيد حسب آخر كشف"],
  CashPageStatementHint: [
    "In the account's currency. If the account is overdrawn, put a minus sign before the number.",
    "بعملة الحساب. إذا الحساب مكشوف، حط ناقص قبل الرقم.",
  ],
  CashPageStatementDay: ["Statement date", "تاريخ الكشف"],
  CashPageNeedDay: ["Choose the date.", "اختار التاريخ."],
  CashPageAskTarget: ["Match statements on it?", "نطابق كشف البنك عليه؟"],
  CashPageNotes: ["Notes", "ملاحظات"],
  CashPageAddNote: [
    "The written balance is kept with the account. It does not change the balance in our books by itself.",
    "الرصيد المكتوب بينحفظ مع الحساب، وما بيغيّر الرصيد بدفاترنا لحاله.",
  ],
  CashPageAddDo: ["Add it", "ضيف الحساب"],

  // The page of matching, reached from the bank's line
  Books_match: ["Match the bank statement", "مطابقة كشف البنك"],
  Books_match_hint: ["Every line at the bank should have a movement here", "كل سطر عند البنك لازم يكون إله حركة عنا"],
  BooksBackCash: ["Back to cash and banks", "ارجع للصندوق والبنوك"],
  CashPageNoTarget: ["No account is chosen for matching statements yet.", "ما في حساب مختار لمطابقة الكشف لسا."],
  CashPageChooseTarget: ["Choose one in cash and banks", "اختار حساب من صفحة الصندوق والبنوك"],
});
export const accountingCashEn = accountingCashMessages.en;
export const accountingCashAr = accountingCashMessages.ar;
