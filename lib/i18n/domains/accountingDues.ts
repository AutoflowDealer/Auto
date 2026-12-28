import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The page of money customers owe us (SCRUM-1207). A `_one`/`_two`/`_few`/`_other` family is read through
 * `counted`; [brackets] mark the coloured words of a headline. `Books_<part>` names the four pages reached from it.
 */
const accountingDuesMessages = defineBilingualMessages({
  DuesTitle: ["Money owed to us", "إلنا عند الناس"],
  DuesNote: ["Who has to pay us, and when", "مين لازم يدفع لنا، وإيمتى"],
  DuesNew: ["Record a new debt", "سجّل دين جديد"],
  DuesElsewhere: ["Also owed to us", "وكمان إلنا"],
  DuesFinance: ["Finance companies", "شركات التمويل"],

  // The sentence at the top
  DuesReading: ["Adding up what customers owe us", "عم نحسب كم إلنا على العملاء"],
  DuesUnread: ["We could not work out what customers owe us.", "ما قدرنا نعرف كم إلنا على العملاء."],
  DuesUnreadNote: ["The recorded debts at the end of the page may still open.", "الديون المسجّلة بآخر الصفحة ممكن تفتح."],
  DuesOwe: ["Customers owe us [{amount}].", "إلنا على العملاء [{amount}]."],
  DuesOweLeast: ["Customers owe us [at least {amount}].", "إلنا على العملاء [{amount} على الأقل]."],
  DuesOweLate: ["Customers owe us {amount}, and [{late} of it is late].", "إلنا على العملاء {amount}، منها [{late} متأخرة]."],
  DuesOweLateLeast: [
    "Customers owe us at least {amount}, and [at least {late} of it is late].",
    "إلنا على العملاء {amount} على الأقل، منها [{late} متأخرة على الأقل].",
  ],
  DuesOweAllLate: ["Customers owe us {amount}, and [all of it is late].", "إلنا على العملاء {amount}، و[كلها متأخرة]."],
  DuesNone: ["No customer owes us anything.", "ما إلنا شي على أي عميل."],
  DuesNoneNote: [
    "When you sell on instalments, or part of a price is left, it shows here.",
    "لما تبيع بالأقساط، أو يضل باقي من السعر، بيبيّن هون.",
  ],
  DuesCalm: ["Nobody is late", "ما حدا متأخر"],
  DuesLatePeople_one: ["1 customer is late", "عميل واحد متأخر"],
  DuesLatePeople_two: ["2 customers are late", "عميلين متأخرين"],
  DuesLatePeople_few: ["{n} customers are late", "{n} عملاء متأخرين"],
  DuesLatePeople_other: ["{n} customers are late", "{n} عميل متأخر"],
  DuesLatePeopleMore: ["{n} or more customers are late", "عملاء متأخرين: {n} أو أكثر"],
  DuesPartNote: [
    "We could not read every debt. Any amount here may be more, and somebody may be late without showing here.",
    "ما قدرنا نقرأ كل الديون. أي مبلغ هون ممكن يكون أكثر، وممكن حدا متأخر وما بيّن هون.",
  ],
  // In the place of "nobody is late", while a newer answer is on its way
  DuesAgain: ["Reading it again now", "عم نقرأها من جديد"],
  DuesStart: ["Start with {name}", "ابدأ بـ {name}"],
  DuesBarLate: ["Late", "متأخرة"],
  DuesBarNext: ["Not late yet", "لسا موعدها"],

  // The people
  DuesSearch: ["Search by name", "دوّر بالاسم"],
  DuesShow_all: ["All", "الكل"],
  DuesShow_late: ["Late", "متأخرين"],
  DuesShow_next: ["Not late", "مش متأخرين"],
  DuesShow_unknown: ["Not known", "مش معروف"],
  DuesGroup_late: ["Late", "متأخرين"],
  DuesGroup_late_order: ["The most late money is first", "اللي متأخر عليه أكثر بالأول"],
  DuesGroup_next: ["Not late yet", "لسا ما إجا موعدهم"],
  DuesGroup_next_order: ["The largest amount is first", "اللي عليه أكثر بالأول"],
  // Of a total read in part: a late debt of theirs may lie past what was read.
  DuesGroup_unknown: ["We do not know if these are late", "ما بنعرف إذا هدول متأخرين"],
  DuesNoMatch: ["Nobody shown here has that name.", "ما في حدا هون بهالاسم."],
  DuesTop: [
    "These are {n} of the {total} customers who owe us. What was recorded for the rest is in the recorded debts, by status.",
    "هدول {n} من اللي إلنا عليهم، وعددهم {total}. ديون الباقي المسجّلة بتلاقيها حسب حالتها.",
  ],
  DuesTopPart: [
    "These are {n} of the customers who owe us. What was recorded for the rest is in the recorded debts, by status.",
    "هدول {n} من اللي إلنا عليهم، وفي غيرهم. ديون الباقي المسجّلة بتلاقيها حسب حالتها.",
  ],
  DuesOpenAll: ["Open the recorded debts", "افتح الديون المسجّلة"],
  DuesRowLate: ["{amount} is late", "{amount} متأخرة"],
  DuesRowLateLeast: ["At least {amount} is late", "{amount} متأخرة على الأقل"],
  DuesRowAllLate: ["All of it is late", "كلها متأخرة"],

  // One person's debts
  DuesPersonReading: ["Reading the debts", "عم نقرأ الديون"],
  DuesPersonFailed: ["We could not read what this customer owes.", "ما قدرنا نقرأ شو على هالعميل."],
  DuesPersonGone: [
    "This customer was removed, so the debts cannot be shown here. The recorded ones are at the end of the page.",
    "هالعميل محذوف، فما بنقدر نبيّن ديونه هون. المسجّل منها بآخر الصفحة.",
  ],
  DuesPersonNone: ["Nothing is open for this customer now.", "ما في شي مفتوح على هالعميل هلأ."],
  DuesPersonLeast: [
    "We could not read all the debts. This customer owes at least {amount}.",
    "ما قدرنا نقرأ كل الديون. على هالعميل {amount} على الأقل.",
  ],
  DuesInvoice: ["Invoice {number}", "فاتورة {number}"],
  DuesInvoiceWhere: ["Paid from its deal", "بتندفع من صفقتها"],
  DuesOpenCustomer: ["Open the customer's page", "افتح صفحة العميل"],

  // When
  DuesLateDays_one: ["Late by 1 day", "متأخرة يوم"],
  DuesLateDays_two: ["Late by 2 days", "متأخرة يومين"],
  DuesLateDays_few: ["Late by {n} days", "متأخرة {n} أيام"],
  DuesLateDays_other: ["Late by {n} days", "متأخرة {n} يوم"],
  DuesLate: ["Late", "متأخرة"],
  DuesToday: ["Due today", "موعدها اليوم"],
  DuesDay: ["Due {day}", "موعدها {day}"],
  DuesSince: ["since {day}", "من {day}"],

  // What can be done about one
  DuesDo_payment: ["Record a payment", "سجّل دفعة"],
  DuesDo_cheque: ["We got a cheque", "أخذنا شيك"],
  DuesDo_date: ["Ask for a new date", "اطلب موعد جديد"],
  DuesDo_refund: ["Ask for a refund", "اطلب ترجيع المبلغ"],

  // What the windows say when the server refuses
  DuesSaleRefused: [
    "This debt belongs to a sale, so it is paid from its deal. Nothing was recorded.",
    "هالدين تابع لبيعة، فبيندفع من صفقتها. ما تسجّل شي.",
  ],
  // A payment that was sent and may be recorded: nothing was heard back, or sending it again was refused
  DuesPaidUnheard: [
    "We did not hear back about this payment, so it may already be recorded. Send the same one again: it is never recorded twice.",
    "ما وصلنا جواب عن هالدفعة، فممكن تكون تسجّلت. ابعت نفس الدفعة كمان مرة: ما بتتسجّل مرتين.",
  ],
  DuesSendAgain: ["Send the same payment again", "ابعت نفس الدفعة كمان مرة"],
  DuesPaidBefore: [
    "An earlier payment for this debt was sent, and it may already be recorded. Check the payments of this debt before you record another.",
    "انبعتت قبل هيك دفعة على هالدين، وممكن تكون تسجّلت. راجع دفعات هالدين قبل ما تسجّل دفعة ثانية.",
  ],
  DuesRefusedMore: [
    "The amount is more than what is left on this debt. Nothing was recorded.",
    "المبلغ أكثر من الباقي على هالدين. ما تسجّل شي.",
  ],
  DuesRefusedClosed: ["This debt is closed now, so nothing was recorded on it.", "هالدين مسكّر هلأ، فما تسجّل عليه شي."],
  DuesRefusedAmount: ["The amount has to be more than zero.", "لازم المبلغ يكون أكثر من صفر."],
  DuesRefusedDate: ["Choose a valid date. Nothing was recorded.", "اختار تاريخ صحيح. ما تسجّل شي."],
  DuesRefusedEarly: [
    "The payment cannot be dated before the day this debt starts from. Nothing was recorded.",
    "ما بصير تاريخ الدفعة يكون قبل يوم بداية هالدين. ما تسجّل شي.",
  ],
  DuesRefusedOpening: [
    "This debt was there before the books were opened, so finance has to review it first. Nothing was recorded.",
    "هالدين من قبل ما تنفتح الدفاتر، فلازم المالية تراجعه بالأول. ما تسجّل شي.",
  ],
  DuesRefusedBusy: [
    "The first try is still being recorded. Wait a moment, then try again.",
    "المحاولة الأولى لسا عم تتسجّل. استنّى شوي وجرّب كمان مرة.",
  ],
  DuesRefusedBank: ["This bank account is not in use any more. Choose another one.", "هالحساب البنكي موقّف. اختار حساب ثاني."],
  DuesRefusedTwice: ["A cheque with this bank and number is already recorded.", "في شيك مسجّل بنفس البنك ونفس الرقم."],
  DuesRefusedCustomer: [
    "This customer was removed, so a new cheque cannot be recorded for them.",
    "هالعميل محذوف، فما بيتسجّل عليه شيك جديد.",
  ],
  DuesRefusedCheque: ["Write the bank and the cheque number.", "اكتب اسم البنك ورقم الشيك."],
  DuesRefusedPending: ["A request like this is already waiting for a decision.", "في طلب زي هاد ناطر قرار."],
  DuesRefusedReason: ["Write the reason first.", "اكتب السبب بالأول."],
  DuesRefusedTitle: ["Write a name for the debt first.", "اكتب اسم للدين بالأول."],
  DuesRefusedCount: ["The number of instalments has to be from 1 to 120.", "عدد الأقساط لازم يكون من 1 إلى 120."],
  DuesRefusedSentBefore: [
    "This was sent before with other details, and it may already be recorded. Check what was recorded before you try again.",
    "هالشي انبعت قبل هيك بتفاصيل ثانية، وممكن يكون تسجّل. راجع المسجّل قبل ما تجرّب كمان مرة.",
  ],

  // What a window says when its debt changed since it was opened
  DuesMovedAmount: [
    "What is left on this debt is now {amount}. Nothing was sent yet. If it is still right, press again.",
    "الباقي على هالدين صار {amount}. لسا ما انبعت شي. إذا لسا صحيح، اكبس كمان مرة.",
  ],
  DuesMovedSettled: [
    "This debt was settled while the window was open, so nothing was sent.",
    "هالدين تسكّر والنافذة مفتوحة، فما انبعت شي.",
  ],
  DuesMovedGone: [
    "This debt changed while the window was open, so nothing was sent. Close it and look at the debt again.",
    "هالدين تغيّر والنافذة مفتوحة، فما انبعت شي. سكّرها وشوف الدين من جديد.",
  ],

  // The end of the page
  DuesAll: ["All recorded debts", "كل الديون المسجّلة"],
  DuesAllHint: ["By status, with the paid and cancelled ones", "حسب حالتها، ومعها المدفوعة والملغية"],
  DuesAllNote: ["Invoices of sales are not in this list.", "فواتير البيع مش بهالقائمة."],
  DuesNoCustomers: [
    "This page shows you recorded debts only. Invoices of sales are not in this list, so there is no total.",
    "هالصفحة بتبيّن لك الديون المسجّلة بس. فواتير البيع مش بهالقائمة، فما في مجموع.",
  ],
  DuesStatus: ["Status of the debt", "حالة الدين"],
  DuesListReading: ["Reading the recorded debts", "عم نقرأ الديون المسجّلة"],
  DuesListNone: ["No debt has this status.", "ما في دين بهالحالة."],
  DuesListEmpty: ["No debt was recorded yet.", "ما في دين مسجّل لسا."],
  DuesListFailed: ["We could not read the recorded debts.", "ما قدرنا نقرأ الديون المسجّلة."],
  DuesRefundOff: ["A refund on a recorded debt is not available during the pilot.", "ترجيع مبلغ على دين مسجّل مش متاح بالمرحلة التجريبية."],
  DuesOf: ["of {amount}", "من أصل {amount}"],
  DuesMonth: ["By month", "حسب الشهر"],
  DuesMonthHint: ["Open recorded debts, on the day each is due", "الديون المسجّلة المفتوحة، كل وحدة بيوم موعدها"],
  DuesMonthFailed: ["We could not read this month's debts.", "ما قدرنا نقرأ ديون هالشهر."],
  DuesMore: ["More about collecting", "كمان عن التحصيل"],

  // The four pages reached from here
  BooksBackDues: ["Back to money owed to us", "رجوع لإلنا عند الناس"],
  Books_payments: ["Payments we received", "الدفعات اللي وصلتنا"],
  Books_payments_hint: ["Every payment, with its day and how it was paid", "كل دفعة، بيومها وكيف اندفعت"],
  "Books_payment-links": ["Payment links", "روابط الدفع"],
  "Books_payment-links_hint": ["Links sent to customers to pay online", "روابط بعتناها للعملاء ليدفعوا أونلاين"],
  "Books_collection-reports": ["Collection reports", "تقارير التحصيل"],
  "Books_collection-reports_hint": ["What came in each day, cheques ahead, and how old the debts are", "شو دخل كل يوم، والشيكات الجاي، وقديش عمر الديون"],
  "Books_collection-requests": ["Requests about debts", "طلبات على الديون"],
  "Books_collection-requests_hint": ["New dates, cancellations and refunds waiting for a decision", "مواعيد جديدة وإلغاء وترجيع، ناطرة قرار"],
});

export const accountingDuesEn = accountingDuesMessages.en;
export const accountingDuesAr = accountingDuesMessages.ar;
