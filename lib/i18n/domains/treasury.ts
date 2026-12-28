import { defineBilingualMessages } from "../defineBilingualMessages";

const messages = defineBilingualMessages({
  BankStatementAmountInvalid: [
    "Enter a valid amount with the currency's decimal precision.",
    "أدخل مبلغاً صحيحاً بعدد المنازل العشرية للعملة.",
  ],
  BankStatementAfterOpening: ["Statement after opening", "كشف لاحق للافتتاح"],
  BankStatementNotComparable: ["Statement cannot be compared to opening", "يتعذّر مقارنة كشف الحساب بالرصيد الافتتاحي"],
  BankLateOpeningBank: ["Bank", "البنك"],
  BankLateOpeningCannotNow: [
    "It cannot be recorded now. Correct the balance or the day, or check that the month is open.",
    "ما بيزبط يتسجل هلأ. صحّح الرصيد أو اليوم، أو تأكد إن الشهر مفتوح.",
  ],
  BankLateOpeningPosted: ["Opening balance posted for this bank.", "تم ترحيل الرصيد الافتتاحي لهذا البنك."],
  BankLateOpeningPostedAfterCutover: ["Posted after opening", "رُحِّل بعد الافتتاح"],
  BankTransferRecord: ["Record transfer", "تسجيل تحويل"],
  BankTransferFrom: ["From", "من"],
  BankTransferTo: ["To", "إلى"],
  BankTransferChooseAccount: ["Choose an account", "اختر حساباً"],
  BankTransferSwap: ["Swap the two accounts", "تبديل الحسابين"],
  BankTransferBalance: ["Balance", "الرصيد"],
  BankTransferNoAccounts: [
    "There is no active bank account to transfer to or from. Add one in Accounting first.",
    "لا يوجد حساب بنكي نشط للتحويل منه أو إليه. أضف حساباً من صفحة المحاسبة أولاً.",
  ],
  BankTransferAccountsUnavailable: [
    "The accounts could not be loaded. Close this window and try again.",
    "تعذّر تحميل الحسابات. أغلق هذه النافذة وحاول مرة أخرى.",
  ],
  BankTransferDate: ["Transfer date", "تاريخ التحويل"],
  BankTransferReference: ["Confirmation reference", "مرجع التأكيد"],
  BankTransferEvidenceHelp: [
    "Enter a transfer that has already been confirmed. Cash transfers require a settled drawer.",
    "سجّل تحويلاً تم تأكيده بالفعل. تتطلب التحويلات النقدية صندوقاً تمت تسويته.",
  ],
  BankTransferRepeat: [
    "Sent before but not confirmed. Recording again won't duplicate it. For a new transfer, change the reference.",
    "سبق إرسال هذا التحويل ولم يتأكد. إعادة تسجيله لن تكرّره. لتحويل جديد، غيّر المرجع.",
  ],
  BankTransferCurrencyMismatch: ["Choose two accounts in the same currency.", "اختر حسابين بالعملة نفسها."],
  BankTransferRecorded: ["Transfer recorded.", "تم تسجيل التحويل."],
  BankTransferReversed: ["Transfer reversed.", "تم عكس التحويل."],
  BankTransferRecordFailed: [
    "The transfer could not be recorded. Check the accounts, posting date and cash drawer.",
    "تعذّر تسجيل التحويل. تحقّق من الحسابات وتاريخ الترحيل وحالة الصندوق.",
  ],
  BankTransferReverseFailed: [
    "The transfer could not be reversed. Check the date, cash drawer and bank reconciliation.",
    "تعذّر عكس التحويل. تحقّق من التاريخ والصندوق والمطابقة البنكية.",
  ],
  BankTransferNewer: ["Newer transfers", "التحويلات الأحدث"],
  BankTransferOlder: ["Older transfers", "التحويلات الأقدم"],
  // SCRUM-1012. The English text must equal LATE_BANK_OPENING_MESSAGES in convex/accounting/lateBankOpening.ts.
  ServerError_LATE_BANK_OPENING_BANK_UNAVAILABLE: [
    "Choose an active bank account of this organization to post its opening balance.",
    "اختر حساباً بنكياً نشطاً من هذه المنشأة لترحيل رصيده الافتتاحي.",
  ],
  ServerError_LATE_BANK_OPENING_INVALID_BALANCE: [
    "This bank's stored opening balance or date cannot be posted. Correct it first. Nothing was posted.",
    "لا يمكن ترحيل الرصيد الافتتاحي المحفوظ لهذا البنك أو تاريخه. صحّحه أولاً. لم يُرحَّل أي شيء.",
  ],
  ServerError_LATE_BANK_OPENING_ALREADY_POSTED: [
    "An opening balance has already been posted for this bank account.",
    "سبق ترحيل رصيد افتتاحي لهذا الحساب البنكي.",
  ],
  ServerError_LATE_BANK_OPENING_NO_ORG_OPENING: [
    "Post the organization's opening balances first. This action only adds a bank created after them.",
    "رحِّل الأرصدة الافتتاحية للمنشأة أولاً. هذا الإجراء مخصص للبنوك التي أُضيفت بعدها.",
  ],
  ServerError_LATE_BANK_OPENING_PERIOD_UNAVAILABLE: [
    "The accounting period for the opening balance date is closed or not open. Nothing was posted.",
    "الفترة المحاسبية لتاريخ الرصيد الافتتاحي مغلقة أو غير مفتوحة. لم يُرحَّل أي شيء.",
  ],
  ServerError_LATE_BANK_OPENING_OWNER_ONLY: [
    "Only an owner can post a bank opening balance.",
    "يستطيع المالك فقط ترحيل الرصيد الافتتاحي لحساب بنكي.",
  ],
  ServerError_LATE_BANK_OPENING_NOT_REVERSIBLE: [
    "A posted bank opening balance cannot be reversed.",
    "لا يمكن عكس الرصيد الافتتاحي المرحَّل لحساب بنكي.",
  ],
  ServerError_LATE_BANK_OPENING_EDIT_REFUSED: [
    "This bank's opening balance has been posted, so its opening balance and date can no longer be changed.",
    "تم ترحيل الرصيد الافتتاحي لهذا البنك، لذا لا يمكن تغيير رصيده الافتتاحي أو تاريخه.",
  ],
  ServerError_LATE_BANK_OPENING_BEFORE_CUTOVER: [
    "This bank's opening balance date is before the organization's opening entry date. Change it to the opening entry date or later. Nothing was posted.",
    "تاريخ الرصيد الافتتاحي لهذا البنك أسبق من تاريخ قيد الافتتاح للمنشأة. غيّره إلى تاريخ قيد الافتتاح أو لاحق. لم يُرحَّل أي شيء.",
  ],
  ServerError_LATE_BANK_OPENING_OPENING_UNPROVABLE: [
    "The organization's opening entry cannot be shown to name every bank it already covers (for example, one of its bank lines names no bank). This bank's opening balance cannot be posted here. Nothing was posted.",
    "لا يمكن إثبات أن قيد الافتتاح للمنشأة يحدد كل البنوك التي يشملها (مثلاً: أحد بنوده البنكية لا يذكر اسم بنك). لا يمكن ترحيل الرصيد الافتتاحي لهذا البنك هنا. لم يُرحَّل أي شيء.",
  ],
  ServerError_LATE_BANK_OPENING_EDIT_UNPROVABLE: [
    "This bank's opening balance and date cannot be changed while the organization's opening entry cannot be shown to name every bank it already covers.",
    "لا يمكن تغيير الرصيد الافتتاحي لهذا البنك أو تاريخه ما دام لا يمكن إثبات أن قيد الافتتاح للمنشأة يحدد كل البنوك التي يشملها.",
  ],
  ServerError_LATE_BANK_OPENING_FIGURES_CHANGED: [
    "The bank's opening figures changed since this screen loaded. Review them and try again. Nothing was posted.",
    "تغيّرت الأرقام الافتتاحية للبنك منذ تحميل هذه الشاشة. راجعها ثم حاول مرة أخرى. لم يُرحَّل أي شيء.",
  ],
});

export const treasuryEn = messages.en;
export const treasuryAr = messages.ar;
