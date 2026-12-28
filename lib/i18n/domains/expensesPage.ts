import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The expenses page and its windows (SCRUM-1207). A `_one`/`_two`/`_few`/`_other` family is read through `counted`;
 * [brackets] mark the coloured words of a headline. `SpendKind_<category>` and `SpendFrom_<way>` are looked up by the
 * server's own values. Plain words only: nobody has to know accounting to say what was paid.
 */
const expensesPageMessages = defineBilingualMessages({
  SpendIntro: ["Where the showroom's money goes", "وين بتروح مصاري المعرض"],
  SpendRecord: ["Record an expense", "سجّل مصروف"],
  SpendReading: ["Reading the expenses", "عم نقرأ المصاريف"],
  SpendFailed: ["We could not load the expenses.", "ما قدرنا نجيب المصاريف."],

  // What waits
  SpendWaitingName: ["Waiting to be paid", "ناطر الدفع"],
  SpendWaiting_one: ["[One expense] is not paid yet", "في [مصروف واحد] لسا ما اندفع"],
  SpendWaiting_two: ["[Two expenses] are not paid yet", "في [مصروفين] لسا ما اندفعوا"],
  SpendWaiting_few: ["[{n} expenses] are not paid yet", "في [{n} مصاريف] لسا ما اندفعت"],
  SpendWaiting_other: ["[{n} expenses] are not paid yet", "في [{n} مصروف] لسا ما اندفعوا"],
  SpendWaitingLeast: ["[At least {n}] not paid yet", "[{n} على الأقل] لسا ما اندفعوا"],
  SpendWaitingUnread: ["Nothing unpaid in what we read so far", "ما في شي ناطر الدفع باللي قرأناه لهلأ"],
  SpendCalm: ["Everything recorded is paid.", "كل المصاريف المسجّلة مدفوعة."],
  SpendCalmSome: ["Everything in this list is paid.", "كل اللي بهالقائمة مدفوع."],
  SpendPay: ["Pay it", "ادفعه"],
  SpendWaitingOthers: ["The manager or the accountant pays them.", "المدير أو المحاسب بيدفعهم."],
  SpendWaitingAll: ["Show all that are not paid", "شوف كل اللي لسا ما اندفع"],
  SpendSince: ["from {day}", "من {day}"],

  // The list
  SpendListName: ["All expenses", "كل المصاريف"],
  SpendFind: ["Search by name, car, kind or who was paid", "ابحث بالاسم أو السيارة أو النوع أو لمين اندفع"],
  SpendShow: ["Which expenses", "أي مصاريف"],
  SpendShow_all: ["All", "الكل"],
  SpendShow_showroom: ["For the showroom", "للمعرض"],
  SpendShow_car: ["For a car", "لسيارة"],
  SpendShow_unpaid: ["Not paid yet", "لسا ما اندفع"],
  SpendKind: ["Kind", "النوع"],
  SpendKindAll: ["Every kind", "كل الأنواع"],
  SpendOrder: ["Order", "الترتيب"],
  SpendOrder_newest: ["Newest first", "الأجدد أول"],
  SpendOrder_oldest: ["Oldest first", "الأقدم أول"],
  SpendOrder_largest: ["Largest first", "الأكبر أول"],
  SpendCount_one: ["One expense", "مصروف واحد"],
  SpendCount_two: ["Two expenses", "مصروفين"],
  SpendCount_few: ["{n} expenses", "{n} مصاريف"],
  SpendCount_other: ["{n} expenses", "{n} مصروف"],
  SpendCountLeast: ["At least {n} expenses", "{n} مصروف على الأقل"],
  SpendMore: ["Show more", "اعرض كمان"],
  SpendEmptyTitle: ["No expenses recorded", "ما في مصاريف مسجّلة"],
  SpendEmptyHint: [
    "Write down the rent, the repairs and the ads, and you will see where the money goes.",
    "سجّل الإيجار والتصليح والإعلانات، وبتعرف وين بتروح المصاري.",
  ],
  SpendEmptyHintReads: [
    "They show here once somebody records them.",
    "بيبيّنوا هون لما حدا يسجّلهم.",
  ],
  SpendEmptySome: ["No expense that you can see", "ما في مصاريف بتقدر تشوفها"],
  SpendNoMatch: ["No expense fits this.", "ما في مصروف هيك."],
  SpendNoMatchYet: ["No expense fits this in what we read so far.", "ما في مصروف هيك باللي قرأناه لهلأ."],
  SpendClear: ["Show all expenses", "اعرض كل المصاريف"],
  SpendPartly: [
    "There are many expenses, and the newest ones are not read yet.",
    "المصاريف كثيرة، والجديدة لسا ما قرأناها.",
  ],
  SpendReadRest: ["Read more", "اقرأ كمان"],
  SpendReadingRest: ["Reading…", "عم نقرأ…"],
  SpendNoCars: [
    "Expenses for cars are not in this list. The manager and the accountant can see them.",
    "مصاريف السيارات مش بهالقائمة. بيشوفها المدير والمحاسب.",
  ],

  // One expense
  SpendPaid: ["Paid", "اندفع"],
  SpendUnpaid: ["Not paid yet", "لسا ما اندفع"],
  SpendForShowroom: ["For the showroom", "للمعرض"],
  SpendForCar: ["For a car", "لسيارة"],
  SpendTo: ["Paid to", "لمين اندفع"],
  SpendToUnpaid: ["To be paid to", "لمين لازم يندفع"],
  SpendHow: ["Paid from", "من وين اندفع"],
  SpendWho: ["Who paid", "مين دفع"],
  SpendTax: ["Tax included in it", "الضريبة من ضمن المبلغ"],
  SpendMonths: ["Covers", "بيغطّي"],
  SpendMonths_one: ["one month", "شهر واحد"],
  SpendMonths_two: ["two months", "شهرين"],
  SpendMonths_few: ["{n} months", "{n} شهور"],
  SpendMonths_other: ["{n} months", "{n} شهر"],
  SpendSeeSpread: ["See how it is spread", "شوف كيف بيتوزّع"],
  SpendBears: ["Who bears it", "مين بيتحمّله"],
  SpendBearsSupplier: ["The car's supplier. We get it back from them.", "مورّد السيارة. بنرجّعه منه."],
  SpendNote: ["Note", "ملاحظة"],
  SpendNotWritten: ["Not written", "مش مكتوب"],
  SpendEdit: ["Edit", "عدّل"],
  SpendDelete: ["Delete", "احذفه"],
  SpendNotFound: [
    "The expense you came for is not in this list. It may have been deleted.",
    "المصروف اللي جيت عشانه مش بهالقائمة. يمكن انحذف.",
  ],
  SpendGone: ["Deleted and undone expenses leave this list.", "المصاريف المحذوفة والملغية ما بتضل بهالقائمة."],
  SpendSalaries: ["Salaries have their own page.", "الرواتب إلها صفحتها."],
  SpendSalariesGo: ["Open salaries", "افتح الرواتب"],

  // Kinds
  SpendKind_REPAIR: ["Repair", "تصليح"],
  SpendKind_MAINTENANCE: ["Maintenance", "صيانة"],
  SpendKind_DETAILING: ["Cleaning and polishing", "تنظيف وتلميع"],
  SpendKind_TRANSPORT: ["Transport", "نقل"],
  SpendKind_MARKETING: ["Ads", "إعلانات"],
  SpendKind_OFFICE: ["Office", "مكتب وضيافة"],
  SpendKind_RENT: ["Rent", "إيجار"],
  SpendKind_UTILITIES: ["Electricity and water", "كهربا ومي"],
  SpendKind_SALARIES: ["Salaries", "رواتب"],
  SpendKind_FEES: ["Lawyer or accountant", "محامي أو محاسب"],
  SpendKind_OTHER: ["Other", "غيره"],
  SpendKind_PREPAID: ["Paid ahead", "مدفوع لقدّام"],

  // Where it was paid from
  SpendFrom_CASH: ["Cash box", "الصندوق"],
  SpendFrom_BANK_TRANSFER: ["Bank transfer", "حوالة بنكية"],
  SpendFrom_CHEQUE: ["Cheque", "شيك"],
  SpendFrom_CARD: ["Card", "بطاقة"],
  SpendFrom_UNPAID: ["Not paid yet", "لسا ما اندفع"],

  // Recording, editing and paying
  SpendRecordNote: ["What was paid, and where from.", "شو اندفع، ومن وين."],
  SpendRecordOk: ["Record it", "سجّله"],
  SpendEditTitle: ["Edit the expense", "عدّل المصروف"],
  SpendEditPaidNote: [
    "Once it is sent to the books, the amount and where it was paid from stay as they are. If they are wrong, it has to be undone and recorded again.",
    "بعد ما ينبعت عالحسابات، المبلغ ومن وين اندفع ما بيتغيّروا. إذا فيهم غلط، لازم ينلغى المصروف ويتسجّل من جديد.",
  ],
  SpendSave: ["Save", "احفظ"],
  SpendPayTitle: ["Pay this expense", "ادفع هالمصروف"],
  SpendPayOk: ["Record the payment", "سجّل الدفع"],
  SpendWhat: ["What was it for?", "شو المصروف؟"],
  SpendWhatHint: ["e.g. Brake pad replacement", "مثلاً: تغيير بريكات"],
  SpendHowMuch: ["How much? ({currency})", "كم؟ ({currency})"],
  SpendHowMuchPlain: ["How much?", "كم؟"],
  SpendWhichDay: ["Which day?", "أي يوم؟"],
  SpendPayDayHint: ["The payment is recorded on this day.", "الدفع بيتسجّل بهاليوم."],
  SpendWhichKind: ["What kind?", "أي نوع؟"],
  SpendWhichCar: ["For which car?", "لأي سيارة؟"],
  SpendWhichCarHint: ["Make, model or chassis", "الماركة أو الشاصي"],
  SpendWhereFrom: ["Where was it paid from?", "من وين اندفع؟"],
  SpendToWhom: ["Who was paid?", "لمين اندفع؟"],
  SpendToWhomHint: ["e.g. Joe's Repair Shop", "مثلاً: كراج الأمان"],
  SpendWhichBank: ["Which bank?", "أي بنك؟"],
  SpendChooseBank: ["Choose the bank", "اختار البنك"],
  SpendReadingBanks: ["Reading the banks…", "عم نقرأ البنوك…"],
  SpendStillPaid: ["Is it paid?", "اندفع ولا لسا؟"],
  SpendBearer: ["Who bears it?", "مين بيتحمّله؟"],
  SpendBearer_SHOWROOM: ["We do", "إحنا"],
  SpendBearer_SUPPLIER: ["The supplier", "المورّد"],
  SpendMoreDetails: ["More details", "تفاصيل أكثر"],
  SpendMoreDetailsHint: ["Tax, who paid, several months", "الضريبة، مين دفع، عدة شهور"],
  SpendNobody: ["Not written", "مش مكتوب"],
  SpendSeveral: ["It covers several months", "بيغطّي أكثر من شهر"],
  SpendSeveralHint: [
    "The amount is spread over them instead of counting in one month.",
    "المبلغ بيتوزّع عليهم بدل ما ينحسب كله بشهر واحد.",
  ],
  SpendHowManyMonths: ["How many months?", "كم شهر؟"],
  SpendFromWhen: ["Starting when?", "من أي يوم؟"],
  SpendFromWhenHint: ["Left empty, it starts in the month of the expense.", "إذا تركته فاضي، بيبدأ من شهر المصروف."],

  SpendNotRead_cars: ["We could not read the cars, so none can be chosen now.", "ما قدرنا نقرأ السيارات، فما بتقدر تختار سيارة هلأ."],
  SpendNotRead_team: ["We could not read the team, so who paid cannot be chosen now.", "ما قدرنا نقرأ الفريق، فما بتقدر تختار مين دفع هلأ."],
  SpendNotRead_banks: ["We could not read the banks, so none can be chosen now.", "ما قدرنا نقرأ البنوك، فما بتقدر تختار بنك هلأ."],
  SpendBanksTooMany: [
    "There are too many open banks to choose from. Close the ones you do not use, then try again.",
    "في بنوك مفتوحة أكثر من اللازم. سكّر اللي ما بتستعملهم، وجرّب كمان مرة.",
  ],
  SpendBanksNone: ["There is no bank to pay from yet. Add one on the accounts page first.", "لسا ما في بنك تدفع منه. ضيف واحد من صفحة الحسابات أول."],
  SpendBankNotWritten: ["The bank was not written down.", "البنك مش مكتوب."],
  SpendBankNotListed: ["A bank that is not in the list of banks to pay from.", "بنك مش موجود بقائمة البنوك اللي بتدفع منها."],
  SpendBankUnknown: ["We could not read which bank.", "ما قدرنا نعرف أي بنك."],
  SpendRetryBank: ["Trying again with the same bank:", "عم نجرّب كمان مرة بنفس البنك:"],
  SpendRetrySame: [
    "We did not hear back the last time, so it may already be recorded. Try again with the same details, so it is not recorded twice.",
    "ما وصلنا جواب المرة الماضية، ويمكن يكون تسجّل. جرّب كمان مرة بنفس التفاصيل، حتى ما يتسجّل مرتين.",
  ],
  SpendSupplierName: ["The car's supplier", "مورّد السيارة"],
  SpendSupplierUnknown: ["We could not read their name.", "ما قدرنا نقرأ اسمه."],
  SpendSupplierPayee: ["Who did the work?", "مين عمل الشغل؟"],
  SpendSupplierPayeeHint: ["We pay them, and the car's supplier gives it back to us.", "بندفعله إحنا، ومورّد السيارة بيرجّعها إلنا."],
  SpendPayeeFixed: ["This cannot change after the payment.", "هاد ما بيتغيّر بعد الدفع."],
  SpendBearerHint: [
    "We pay now and get it back from them. It carries no tax and is not spread over months.",
    "بندفع هلأ وبنرجّعها منه. ما بيكون فيها ضريبة ولا بتتوزّع على شهور.",
  ],
  SpendBearerNeedsLink: [
    "This car is not tied to its supplier yet, so the supplier cannot bear the cost. Someone who manages the accounts can tie it on the car's page.",
    "هالسيارة لسا مش مربوطة بمورّدها، فما بيقدر المورّد يتحمّل المصروف. اللي بيدير الحسابات بيقدر يربطها من صفحة السيارة.",
  ],

  // What recording it does, said before it is recorded
  SpendWill_CASH: ["{amount} leaves the cash box.", "{amount} بتطلع من الصندوق."],
  SpendWill_BANK_TRANSFER: ["{amount} leaves the bank.", "{amount} بتطلع من البنك."],
  SpendWill_CARD: ["{amount} leaves the bank.", "{amount} بتطلع من البنك."],
  SpendWill_CHEQUE: ["A cheque for {amount} goes out, and it counts as out of the bank now.", "بيطلع شيك بـ {amount}، وبينحسب من هلأ إنه طلع من البنك."],
  SpendWill_UNPAID: ["{amount} is written down as not paid yet. Nothing leaves now.", "{amount} بتنكتب إنها لسا ما اندفعت. ما بيطلع شي هلأ."],
  SpendWillSupplier: ["Once it is paid, the car's supplier owes it back to us.", "بعد ما تندفع، مورّد السيارة لازم يرجّعها إلنا."],
  // Said in its place while the dealership's currency is not known. Nothing is sent then, except by a role that never sees it.
  SpendCurrencyReading: [
    "We are still reading the dealership's currency. Nothing can be sent before that.",
    "لسا عم نقرأ عملة المعرض. ما بينبعت شي قبل ما نعرفها.",
  ],
  SpendCurrencyFailed: [
    "We could not read the dealership's currency, so nothing can be sent now. Load the page again.",
    "ما قدرنا نقرأ عملة المعرض، فما بينبعت شي هلأ. حدّث الصفحة وجرّب كمان مرة.",
  ],
  SpendCurrencyOff: [
    "Your role does not show the dealership's currency, so the amount stands here without it.",
    "صلاحيتك ما بتبيّن عملة المعرض، فالمبلغ مكتوب هون بدونها.",
  ],
  // The same where an amount can be typed, and beside an amount with more decimals than that
  SpendTwoDecimals: [
    "The dealership's currency could not be read, so an amount typed here takes at most two decimals.",
    "ما قدرنا نقرأ عملة المعرض، فالمبلغ اللي بتكتبه هون بياخد منزلتين عشريتين بالكثير.",
  ],

  // What is missing, beside its field
  SpendNeedWhat: ["Write what it was for.", "اكتب شو المصروف."],
  SpendNeedShorter: ["Write at most 100 letters.", "اكتب 100 حرف بالكثير."],
  SpendNeedAmount: ["Write an amount above zero.", "اكتب مبلغ أكثر من صفر."],
  SpendNeedFewerDigits: ["This is finer than the currency allows.", "المبلغ فيه كسور أكثر من اللازم."],
  SpendNeedClear: [
    "This can be read as two different amounts. Write it without the comma, or with a point before the decimals.",
    "هالرقم بينقرأ بطريقتين. اكتبه بدون فاصلة، أو حط نقطة قبل الكسور.",
  ],
  SpendNeedCorrect: [
    "This has more decimals than the currency. Correct it here first, then the payment can be recorded.",
    "هالرقم فيه كسور أكثر من كسور العملة. صلّحه هون أول، وبعدين بنسجّل الدفع.",
  ],
  SpendNeedDay: ["Choose the day.", "اختار اليوم."],
  SpendNeedKind: ["Choose the kind.", "اختار النوع."],
  SpendNeedFrom: ["Say where it was paid from.", "احكيلنا من وين اندفع."],
  SpendNeedBank: ["Choose the bank it was paid from.", "اختار البنك اللي اندفع منه."],
  SpendNeedTax: ["Write the tax as a number, or leave it empty.", "اكتب الضريبة رقم، أو اتركها فاضية."],
  SpendNeedTaxLess: ["The tax cannot be more than the amount.", "الضريبة ما بتصير أكثر من المبلغ."],
  SpendNeedMonths: ["Write how many months, from 1 to 600.", "اكتب كم شهر، من 1 لـ 600."],
  SpendNeedLaterStart: ["It cannot start before the month of the expense.", "ما بيصير يبدأ قبل شهر المصروف."],
  SpendNeedShorterNote: ["Write at most 1,000 letters in the note.", "اكتب بالملاحظة 1,000 حرف بالكثير."],
  SpendNeedReason: ["Write why.", "اكتب ليش."],

  // Deleting, and undoing one that went to the books: it is written there, or still waits to be. The server does not say which.
  SpendDeleteTitle: ["Delete this expense?", "تحذف هالمصروف؟"],
  SpendDeleteUnpaid: ["It is not paid, so no money is affected. It cannot be brought back.", "لسا ما اندفع، فما بيتأثر أي مبلغ. بعد الحذف ما بيرجع."],
  SpendDeletePaid: [
    "It is paid. If it was already sent to the books, we ask you why and undo it there.",
    "هالمصروف مدفوع. إذا انبعت عالحسابات، بنسألك ليش وبنلغيه من هناك.",
  ],
  SpendDeleteOk: ["Delete it", "احذفه"],
  SpendUndoTitle: ["Undo this expense?", "تلغي هالمصروف؟"],
  SpendUndoNote: [
    "It was already sent to the books, so it was not deleted. Undoing it cancels it there as well, and it leaves this list.",
    "هالمصروف انبعت عالحسابات، فما انحذف. الإلغاء بيلغيه هناك كمان، وبيطلع من هالقائمة.",
  ],
  SpendUndoWhy: ["Why?", "ليش؟"],
  SpendUndoOk: ["Undo it", "الغيه"],
  SpendUndoAsk: [
    "It was already sent to the books, so it was not deleted. Someone who manages the accounts can undo it.",
    "هالمصروف انبعت عالحسابات، فما انحذف. اللي بيدير الحسابات بيقدر يلغيه.",
  ],
  SpendUndoSupplier: [
    "It was already sent to the books, and the car's supplier bears it. Undoing this kind is not open yet. Nothing has changed.",
    "هالمصروف انبعت عالحسابات، ومورّد السيارة هو اللي بيتحمّله. إلغاء هالنوع لسا مش مفتوح. ما تغيّر شي.",
  ],

  // Afterwards
  SpendDone_recorded: ["The expense is recorded.", "تسجّل المصروف."],
  SpendDone_edited: ["The changes are saved.", "انحفظ التعديل."],
  SpendDone_paid: ["The payment is recorded.", "تسجّل الدفع."],
  SpendDone_deleted: ["The expense is deleted.", "انحذف المصروف."],
  SpendDone_undone: ["The expense is undone. It is no longer in this list.", "انلغى المصروف. ما عاد بهالقائمة."],

  // It is not what it was when the window opened
  SpendMovedGone: ["This expense is no longer in the list. Nothing was sent.", "هالمصروف ما عاد بالقائمة. ما انبعت شي."],
  SpendMovedChanged: [
    "This expense changed after you opened it. Nothing was sent. Close this and open it again.",
    "هالمصروف تغيّر بعد ما فتحته. ما انبعت شي. سكّر هالشباك وافتحه من جديد.",
  ],
  SpendMovedUnknown: ["We cannot check this expense right now. Nothing was sent. Try again.", "ما قدرنا نتأكد من هالمصروف هلأ. ما انبعت شي. جرّب كمان مرة."],

  // What the server refuses with a sentence of its own
  SpendRefusedGone: ["This expense was already deleted.", "هالمصروف محذوف من قبل."],
  SpendRefusedNotInBooks: ["It is not in the books after all. You can delete it.", "طلع مش داخل بالحسابات. فيك تحذفه."],
  SpendRefusedBusy: ["Too many tries. Wait a minute and try again.", "محاولات كثيرة. استنّى دقيقة وجرّب كمان مرة."],
  SpendRefusedCar: ["This car is not in the showroom's list any more.", "هالسيارة ما عادت بقائمة المعرض."],
  SpendRefusedLocked: [
    "It was already sent to the books, so the amount, the day, the kind, the car and where it was paid from cannot change. To correct them, it has to be undone and recorded again.",
    "انبعت عالحسابات، فالمبلغ واليوم والنوع والسيارة ومن وين اندفع ما بيتغيّروا. لتصحيحهم، لازم ينلغى المصروف ويتسجّل من جديد.",
  ],
  SpendRefusedFromBank: [
    "It was paid from a bank, so it cannot go back to not paid here. Nothing was changed.",
    "اندفع من بنك، فما بيرجع لـ«لسا ما اندفع» من هون. ما تغيّر شي.",
  ],
  SpendRefusedSalary: ["Salaries are recorded on the salaries page, so they are not counted twice.", "الرواتب بتتسجّل من صفحة الرواتب، حتى ما تنحسب مرتين."],
  SpendRefusedBearer: ["Who bears a paid expense cannot change.", "مين بيتحمّل المصروف ما بيتغيّر بعد الدفع."],
  SpendRefusedPayee: ["Who was paid cannot change after the payment.", "اللي اندفعله ما بيتغيّر بعد الدفع."],
  SpendRefusedBank: ["Choose the bank it was paid from.", "اختار البنك اللي اندفع منه."],
  SpendRefusedProvider: ["Choose who did the work.", "اختار مين عمل الشغل."],
  SpendRefusedSupplier: ["We could not match this car's supplier. Check the supplier on the car's page.", "ما قدرنا نعرف مورّد هالسيارة. شوف المورّد بصفحة السيارة."],
  SpendRefusedPayer: ["This person is not on the team any more.", "هالشخص ما عاد بالفريق."],
  SpendRefusedNeedsCar: ["A cost the supplier bears needs one of their cars.", "اللي بيتحمّله المورّد لازم يكون لسيارة من سياراته."],
  SpendRefusedSupplierMonths: ["A cost the supplier bears cannot cover several months.", "اللي بيتحمّله المورّد ما بيتوزّع على شهور."],
  SpendRefusedSupplierTax: ["A cost the supplier bears cannot carry tax.", "اللي بيتحمّله المورّد ما بيكون فيه ضريبة."],
  SpendRefusedNothing: ["The expense could not be recorded. Try again.", "ما قدرنا نسجّل المصروف. جرّب كمان مرة."],
});

export const expensesPageEn = expensesPageMessages.en;
export const expensesPageAr = expensesPageMessages.ar;
