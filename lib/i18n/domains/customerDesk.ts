import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The customers list and its dialogs (SCRUM-1207). `_one`, `_two`, `_few`, `_many` and `_other`
 * are the forms of one counted sentence (see `counted`); {n} is the count, {word} the count in words.
 */
const customerDeskMessages = defineBilingualMessages({
  FolkTitle: ["Customers", "العملاء"],
  FolkNote: ["Everyone who bought or asked", "كل حدا اشترى أو سأل"],
  FolkFromExcel: ["From an Excel file", "من ملف إكسل"],
  FolkLoading: ["Opening the customers", "عم نفتح العملاء"],
  FolkFailed: ["The customers could not be opened.", "ما قدرنا نفتح العملاء."],

  // What is needed now
  FolkHave_one: ["You have one customer.", "عندك عميل واحد."],
  FolkHave_two: ["You have {n} customers.", "عندك عميلين."],
  FolkHave_few: ["You have {n} customers.", "عندك {n} عملاء."],
  FolkHave_other: ["You have {n} customers.", "عندك {n} عميل."],
  // Someone who was removed can still owe, so these do not count them among the customers above.
  FolkOwe_one: ["[One customer owes us {amount}.]", "[عميل واحد عليه إلنا {amount}.]"],
  FolkOwe_two: ["[Two customers owe us {amount}.]", "[عميلين عليهم إلنا {amount}.]"],
  FolkOwe_few: ["[{n} customers owe us {amount}.]", "[{n} عملاء عليهم إلنا {amount}.]"],
  FolkOwe_other: ["[{n} customers owe us {amount}.]", "[{n} عميل عليهم إلنا {amount}.]"],
  FolkOweUnsure: [
    "[We could not count everything], so we do not say here how much we are owed. To follow it up, open accounting, then Collections.",
    "[ما قدرنا نحسب كل شي]، فما بنقدر نقول هون كم إلنا. للمتابعة افتح المحاسبة، وبعدها التحصيلات.",
  ],
  FolkTurnLate: ["Needed now: {amount} is late", "مطلوب هلأ: في {amount} متأخرة"],
  FolkTurnNotLate: ["Nothing is late", "ما في شي متأخر"],
  FolkTurnUnsure: ["Not everything could be checked", "ما قدرنا نتأكد من كل شي"],
  FolkTurnCalm: ["Nothing is needed now", "ما في شي مطلوب هلأ"],
  FolkFollow: ["Follow up the money", "تابع المبالغ"],
  FolkAllOwing: ["Show everyone who owes us", "بيّن كل اللي عليهم"],
  FolkSomeOwing: ["Show {n} of the {total} who owe us", "بيّن {n} من أصل {total} عليهم"],
  FolkMoneyFailed: ["We could not read the amounts, so we do not know who owes us.", "ما قدرنا نقرأ المبالغ، فما بنعرف مين عليه."],

  // Finding someone
  FolkSearch: ["Search by name, phone or national ID", "دوّر بالاسم أو التلفون أو الرقم الوطني"],
  FolkClear: ["Clear search", "امسح البحث"],
  FolkTwoLetters: ["Write two letters or more.", "اكتب حرفين أو أكثر."],
  FolkFilter: ["Which customers", "أي عملاء"],
  FolkShow_all: ["All", "الكل"],
  FolkShow_owe: ["Owe us", "عليهم فلوس"],
  FolkShow_deal: ["Open deal", "صفقة مفتوحة"],
  FolkShow_nophone: ["No phone", "ناقص رقمهم"],

  // One customer in the list
  FolkOpen: ["Open {name}", "افتح {name}"],
  FolkNoPhone: ["No phone number", "ناقص رقمه"],
  FolkCall: ["Call {name}", "اتصل مع {name}"],
  FolkWhatsApp: ["WhatsApp to {name}", "واتساب مع {name}"],
  FolkOwes: ["owes us", "إلنا عنده"],
  FolkOwesNothing: ["Owes nothing", "ما عليه إشي"],
  FolkOwedUnknown: ["Could not check what is owed", "ما قدرنا نتأكد شو عليه"],
  FolkAllLate: ["All of it is late", "كله متأخر"],
  FolkPartLate: ["{amount} of it is late", "منهم {amount} متأخرة"],
  FolkNoneLate: ["Not late", "مش متأخر"],
  FolkDeal: ["Open deal", "صفقة مفتوحة"],
  FolkDealNumber: ["Deal {number}", "صفقة {number}"],
  FolkDealUnknown: ["Could not check their deals", "ما قدرنا نتأكد من صفقاته"],
  FolkDealMore: ["and other open deals", "وصفقات مفتوحة ثانية"],
  FolkDealCars: ["and other cars", "وسيارات ثانية"],
  FolkMenu: ["More for {name}", "خيارات {name}"],
  FolkEdit: ["Edit", "عدّل"],
  FolkRemove: ["Remove", "شيله"],
  FolkOneFailed: ["Their details could not be opened.", "ما قدرنا نفتح معلوماته."],
  FolkLinkFailed: [
    "We could not open the customer in this link. They may have been removed.",
    "ما قدرنا نفتح العميل اللي بالرابط. ممكن يكون انشال.",
  ],

  // Under the list
  FolkShowing: [
    "Showing {n} of {total}. To find someone else, search by their name, phone or national ID.",
    "ظاهر {n} من {total}. إذا بدك حدا غيرهم، دوّر باسمه أو تلفونه أو رقمه الوطني.",
  ],
  FolkShowingSome: [
    "Showing {n}. To find someone else, search by their name, phone or national ID.",
    "ظاهر {n}. إذا بدك حدا غيرهم، دوّر باسمه أو تلفونه أو رقمه الوطني.",
  ],
  FolkLooked_one: ["Out of the one customer we looked at.", "من عميل واحد شفناه."],
  FolkLooked_two: ["Out of the {n} customers we looked at.", "من عميلين شفناهم."],
  FolkLooked_few: ["Out of the {n} customers we looked at.", "من {n} عملاء شفناهم."],
  FolkLooked_other: ["Out of the {n} customers we looked at.", "من {n} عميل شفناهم."],
  FolkUnchecked_one: ["One of them could not be checked, and is not shown.", "في واحد ما قدرنا نتأكد منه، ومش ظاهر هون."],
  FolkUnchecked_two: ["{n} of them could not be checked, and are not shown.", "في اثنين ما قدرنا نتأكد منهم، ومش ظاهرين هون."],
  FolkUnchecked_few: ["{n} of them could not be checked, and are not shown.", "في {n} ما قدرنا نتأكد منهم، ومش ظاهرين هون."],
  FolkUnchecked_other: ["{n} of them could not be checked, and are not shown.", "في {n} ما قدرنا نتأكد منهم، ومش ظاهرين هون."],
  FolkLookFurther: ["Look at more customers", "شوف عملاء كمان"],
  FolkOwingTop: ["These are {n} of the {total} who owe us, the most late first.", "هدول {n} من أصل {total} عليهم إلنا، والأكثر تأخير أول."],
  // The address of accounting opens a section, not a tab in it, so the words name the tab.
  FolkOwingRest: ["To follow up, open accounting, then Collections", "للمتابعة افتح المحاسبة، وبعدها التحصيلات"],
  FolkFirst50: ["These are the first {n}. Write more of the name or the number.", "هدول أول {n}. اكتب أكثر من الاسم أو الرقم."],
  FolkFound_zero: [
    "Not found by this word. Try the first name only, or the whole number.",
    "ما لقينا حدا بهالكلمة. جرّب الاسم الأول لحاله، أو الرقم كامل.",
  ],
  FolkFound_one: ["Found one customer.", "لقينا عميل واحد."],
  FolkFound_two: ["Found {n} customers.", "لقينا عميلين."],
  FolkFound_few: ["Found {n} customers.", "لقينا {n} عملاء."],
  FolkFound_other: ["Found {n} customers.", "لقينا {n} عميل."],
  FolkNoneOwe: ["Nobody owes us anything.", "ما حدا عليه إلنا إشي."],
  FolkNoneHere: ["None of these.", "ما في حدا منهم."],
  FolkReadsFailed: ["What some customers owe or have open could not be checked.", "في عملاء ما قدرنا نتأكد شو عليهم أو شو صفقاتهم."],
  FolkReadsFailedDeals: ["The open deals of some customers could not be checked.", "في عملاء ما قدرنا نتأكد من صفقاتهم."],
  FolkSearchFailed: ["The search did not work.", "البحث ما زبط."],

  FolkEmpty: ["The customer book is empty", "دفتر العملاء فاضي"],
  FolkEmptyNote: [
    "Anyone you make a quote for is added by itself. If you have names in an Excel file, bring them in at once.",
    "أي حدا بتعمله عرض سعر بينضاف لحاله. وإذا عندك أسماء بملف إكسل، ارفعها مرة وحدة.",
  ],
  FolkEmptyLook: ["Customers show here once the sales team adds them.", "العملاء بيظهروا هون لما فريق البيع يضيفهم."],

  // Adding, changing and removing
  FolkAddNote: ["If we already have the phone or the email, we tell you before adding.", "إذا التلفون أو الإيميل عنا من قبل، بنقلك قبل ما ينضاف."],
  FolkEditNote: ["A field you empty is really emptied, except the email.", "إذا فضّيت خانة بتنمسح فعلاً، إلا الإيميل."],
  FolkFirstName: ["First Name", "الاسم الأول"],
  FolkLastName: ["Last Name", "اسم العيلة"],
  FolkPhone: ["Phone", "التلفون"],
  FolkEmail: ["Email", "الإيميل"],
  FolkWhatsAppOther: ["WhatsApp, if different", "واتساب إذا غير التلفون"],
  FolkNationalId: ["National ID or passport", "الرقم الوطني أو الجواز"],
  FolkAddress: ["Address", "العنوان"],
  FolkNeedFirst: ["Write the first name.", "اكتب الاسم الأول."],
  FolkNeedLast: ["Write the last name.", "اكتب اسم العيلة."],
  FolkBadEmail: ["This email is not complete.", "الإيميل مش كامل."],
  FolkEmailStays: ["An email cannot be emptied yet. Write the right one.", "الإيميل ما بينمسح لسا. اكتب الصحيح مكانه."],
  FolkSame: ["We already have a customer with this phone or email:", "عنا عميل بنفس التلفون أو الإيميل:"],
  FolkLeaveNote: ["What you wrote here is not saved and will be lost.", "اللي كتبته هون مش محفوظ وبيروح."],
  FolkLeaveOpen: ["Leave it and open {name}", "اتركه وافتح {name}"],
  FolkKeepWriting: ["Keep writing", "كمّل كتابة"],
  FolkSave: ["Save", "احفظ"],
  FolkFieldsNotSaved: [
    "The customer was added, but the extra fields were not saved. Press Save to try them again.",
    "انضاف العميل، بس الخانات الإضافية ما انحفظت. اكبس احفظ لنجرّب كمان مرة.",
  ],
  FolkFieldsNotKept: ["The extra fields were not saved. Try again.", "الخانات الإضافية ما انحفظت. جرّب كمان مرة."],
  FolkFieldsHidden: [
    "The extra fields cannot be shown now. What you wrote in them is kept here, but not saved.",
    "الخانات الإضافية ما عم تظهر هلأ. اللي كتبته فيها لسا هون، بس ما انحفظ.",
  ],
  FolkFieldsShow: ["Show them again", "بيّنهم كمان مرة"],
  FolkRemoveTitle: ["Remove the customer?", "تشيل العميل؟"],
  FolkRemoveNote: ["They leave the list. Someone with a sale or a lead cannot be removed.", "بينشال من القائمة. اللي إله بيع أو طلب ما بينشال."],
  FolkCannotRemove: ["The customer was not removed", "العميل ما انشال"],

  // Why the server said no
  FolkNoSamePhone: ["Another customer already has this phone number.", "في عميل ثاني بنفس الرقم."],
  FolkNoSameEmail: ["Another customer already has this email.", "في عميل ثاني بنفس الإيميل."],
  FolkNoLeads: ["They have a lead. Delete the lead first.", "إله طلب مفتوح عند المهتمين. احذف الطلب أول."],
  FolkNoSales: ["They have a sale on file.", "إله بيع مسجّل."],
  FolkNoDeposit: ["We still hold a deposit of theirs. Settle it first.", "لسا إله عربون عنا. سوّيه أول."],
  FolkNoGone: ["This customer is no longer on the list.", "هالعميل ما عاد بالقائمة."],
  FolkNoTooFast: ["Too many changes at once. Wait a moment and try again.", "تغييرات كثيرة مرة وحدة. استنى شوي وجرّب."],
  FolkNoOther: ["It did not work. Try again.", "ما زبطت. جرّب كمان مرة."],
});

export const customerDeskEn = customerDeskMessages.en;
export const customerDeskAr = customerDeskMessages.ar;
