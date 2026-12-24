import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The accounting front page and the names of its parts (SCRUM-1207). `Books_<part>` is a part's name,
 * on its door and as its own title, and `Books_<part>_hint` says what is inside. A `_one`/`_two`/`_few`/
 * `_other` family is read through `counted`; [brackets] mark the coloured words of a headline.
 * Plain words only: the formal names are inside the parts.
 */
const accountingFrontMessages = defineBilingualMessages({
  BooksIntro: ["What people owe us, what is in the banks, and what to do now", "كم إلنا عند الناس، وكم بالبنوك، وشو لازم ينعمل هلأ"],
  BooksReading: ["Reading the accounts", "عم نقرأ الحسابات"],
  BooksBack: ["Back to accounting", "رجوع للمحاسبة"],

  // The sentence
  BooksCustomersOwe: ["Customers owe us [{customers}].", "إلنا عند العملاء [{customers}]."],
  BooksCustomersOweLeast: ["Customers owe us [at least {customers}].", "إلنا عند العملاء [{customers} على الأقل]."],
  BooksCustomersOweNone: ["No customer owes us anything.", "ما إلنا شي عند العملاء."],
  BooksCustomersOweUnread: ["We could not work out what customers owe.", "ما قدرنا نعرف كم إلنا عند العملاء."],
  BooksFinanceOwe: ["Finance companies owe us {finance}.", "إلنا عند شركات التمويل {finance}."],
  BooksFinanceOweNone: ["No finance company owes us anything.", "ما إلنا شي عند شركات التمويل."],
  BooksFinanceOweUnread: [
    "We could not work out what finance companies owe.",
    "ما قدرنا نعرف كم إلنا عند شركات التمويل.",
  ],
  BooksOwedUnread: ["We could not work out what we are owed.", "ما قدرنا نعرف كم إلنا عند الناس."],

  // The bars under it
  BooksBar_customers: ["Customers owe us", "عند العملاء"],
  BooksBar_finance: ["Finance companies owe us", "عند شركات التمويل"],
  BooksBar_banks: ["In the banks", "بالبنوك"],
  BooksAtLeast: ["at least {amount}", "{amount} على الأقل"],
  BooksNothing: ["Nothing", "ما في شي"],
  BooksNoBank: ["No bank account yet", "ما في حساب بنك لسا"],
  BooksUnread: ["Could not be read", "ما انقرأ"],
  BooksUnsure: ["The balance is not certain yet", "الرصيد مش مؤكد لسا"],
  BooksReadingOne: ["Being read", "عم ينقرأ"],

  // Whose turn it is
  BooksWaiting_one: ["1 request is waiting for your decision", "طلب واحد ناطر قرارك"],
  BooksWaiting_two: ["2 requests are waiting for your decision", "طلبين ناطرين قرارك"],
  BooksWaiting_few: ["{n} requests are waiting for your decision", "{n} طلبات ناطرة قرارك"],
  BooksWaiting_other: ["{n} requests are waiting for your decision", "{n} طلب ناطر قرارك"],
  BooksWaitingMore: ["{n} or more requests are waiting for your decision", "طلبات ناطرة قرارك: {n} أو أكثر"],
  BooksReview: ["Review the requests", "راجع الطلبات"],
  BooksCalm: ["Nothing is needed from you now", "ما في شي مطلوب منك هلأ"],
  BooksNotChecked: ["Could not check: {things}.", "ما قدرنا نتأكد من: {things}."],
  BooksThing_customers: ["what customers owe", "ديون العملاء"],
  BooksThing_finance: ["what finance companies owe", "حساب شركات التمويل"],
  BooksThing_banks: ["the bank balances", "أرصدة البنوك"],
  BooksThing_waiting: ["the requests waiting for you", "الطلبات الناطرة قرارك"],
  BooksThing_collections: ["the cheques", "الشيكات"],
  BooksThing_setup: ["whether the accounts are ready", "جاهزية الحسابات"],
  BooksThing_failed: ["the entries that did not reach the books", "الحركات اللي ما دخلت الدفاتر"],

  // What is waiting
  BooksAlso: ["Also waiting", "وكمان ناطر"],
  BooksTodoChart: ["The list of accounts is not ready", "قائمة الحسابات مش جاهزة"],
  BooksTodoChartWhy: ["Until it is, sales and expenses do not reach the books.", "لحد ما تجهز، البيع والمصاريف ما بتدخل الدفاتر."],
  BooksTodoChartDo: ["Set it up", "جهّزها"],
  BooksTodoChartLook: ["Open it", "افتحها"],
  BooksTodoPeriod: ["No month is open for today", "ما في شهر مفتوح لليوم"],
  BooksTodoPeriodWhy: ["What happens today waits until the month is opened.", "اللي بيصير اليوم بيضل ناطر لحد ما ينفتح الشهر."],
  BooksTodoPeriodDo: ["Open the month", "افتح الشهر"],
  BooksTodoPeriodLook: ["See the months", "شوف الشهور"],
  BooksTodoFailed_one: ["1 entry did not reach the books", "حركة وحدة ما دخلت الدفاتر"],
  BooksTodoFailed_two: ["2 entries did not reach the books", "حركتين ما دخلوا الدفاتر"],
  BooksTodoFailed_few: ["{n} entries did not reach the books", "{n} حركات ما دخلت الدفاتر"],
  BooksTodoFailed_other: ["{n} entries did not reach the books", "{n} حركة ما دخلت الدفاتر"],
  BooksTodoFailedMore: ["{n} or more entries did not reach the books", "حركات ما دخلت الدفاتر: {n} أو أكثر"],
  BooksTodoFailedWhy: ["Recording failed. The page says why.", "التسجيل ما زبط. السبب مكتوب بالصفحة."],
  BooksTodoFailedDo: ["See why", "شوف السبب"],
  BooksTodoPending_one: ["1 entry is waiting to enter the books", "حركة وحدة ناطرة تدخل الدفاتر"],
  BooksTodoPending_two: ["2 entries are waiting to enter the books", "حركتين ناطرين يدخلوا الدفاتر"],
  BooksTodoPending_few: ["{n} entries are waiting to enter the books", "{n} حركات ناطرة تدخل الدفاتر"],
  BooksTodoPending_other: ["{n} entries are waiting to enter the books", "{n} حركة ناطرة تدخل الدفاتر"],
  BooksTodoPendingMore: ["{n} or more entries are waiting to enter the books", "حركات ناطرة تدخل الدفاتر: {n} أو أكثر"],
  BooksTodoPendingWhy: ["Not in the figures of the books yet.","لسا مش محسوبة بأرقام الدفاتر."],
  BooksTodoPendingDo: ["See them", "شوفها"],
  BooksTodoLate: ["Customers are late with {amount}", "العملاء متأخرين بـ {amount}"],
  BooksTodoLateLeast: ["Customers are late with at least {amount}", "العملاء متأخرين بـ {amount} على الأقل"],
  BooksTodoLateWhy: ["The day to pay has passed.", "مرق موعد الدفع."],
  BooksTodoLateDo: ["See who is late", "شوف مين متأخر"],
  BooksTodoCheques_one: ["1 cheque is dated within a week", "شيك واحد موعده خلال أسبوع"],
  BooksTodoCheques_two: ["2 cheques are dated within a week", "شيكين موعدهم خلال أسبوع"],
  BooksTodoCheques_few: ["{n} cheques are dated within a week", "{n} شيكات موعدها خلال أسبوع"],
  BooksTodoCheques_other: ["{n} cheques are dated within a week", "{n} شيك موعده خلال أسبوع"],
  BooksTodoChequesMore: ["{n} or more cheques are dated within a week", "شيكات موعدها خلال أسبوع: {n} أو أكثر"],
  BooksTodoChequesWhy: ["Cheques already at the bank are counted too.", "محسوبة معها الشيكات اللي صارت بالبنك."],
  BooksTodoChequesDo: ["See the cheques", "شوف الشيكات"],
  BooksLookOnly: ["You can look only. The accountant records, and the manager approves.", "إنت بتشوف بس. المحاسب بيسجّل، والمدير بيوافق."],

  // A dealership with nothing in its books
  BooksStart: ["Start here", "ابدأ من هون"],
  BooksStartWhat: ["Write down what you had on day one", "اكتب شو كان معك أول يوم"],
  BooksStartWhy: [
    "Cash and bank balances, who owes you and whom you owe. After that, sales and expenses enter the books as you record them.",
    "كم بالصندوق والبنوك، ومين مدين إلك، ولمين عليك. بعدها كل بيعة ومصروف بيدخل الدفاتر لما تسجّله.",
  ],
  BooksStartDo: ["Start the opening balances", "ابدأ أرصدة أول يوم"],
  BooksStartBank: ["Add a bank account", "ضيف حساب بنك"],
  BooksStartOther: ["The accountant or the owner starts this.", "المحاسب أو صاحب المعرض بيبدأها."],

  // The doors
  BooksGroup_daily: ["Every day", "كل يوم"],
  BooksGroup_month: ["Month end", "آخر الشهر"],
  BooksGroup_books: ["The books", "الدفاتر"],
  BooksGroup_setup: ["Setup", "التجهيز"],
  Books_dues: ["Money customers owe us", "إلنا عند العملاء"],
  Books_dues_hint: ["Who owes, how much, and since when", "مين عليه، وكم، ومن إيمتى"],
  "Books_finance-dues": ["Money finance companies owe us", "إلنا عند شركات التمويل"],
  "Books_finance-dues_hint": ["What each company still has to pay, deal by deal", "شو باقي على كل شركة، صفقة صفقة"],
  Books_cheques: ["Cheques", "الشيكات"],
  Books_cheques_hint: ["In hand, at the bank, and returned", "اللي معنا، واللي بالبنك، واللي رجعت"],
  Books_cash: ["Cash and banks", "الصندوق والبنوك"],
  Books_cash_hint: ["Bank accounts, transfers, and matching the statement", "حسابات البنوك، والتحويل بينها، ومطابقة الكشف"],
  Books_drawer: ["Cash count", "عدّ الصندوق"],
  Books_drawer_hint: ["Open the drawer and count it at closing", "افتح الصندوق وعدّه آخر الدوام"],
  Books_close: ["Close the month", "تسكير الشهر"],
  Books_close_hint: ["Review the month, then close it", "راجع الشهر وبعدها سكّره"],
  Books_prepaid: ["Costs paid in advance", "مصاريف دفعناها مقدّم"],
  Books_prepaid_hint: ["Rent or insurance, counted month by month", "إيجار أو تأمين بينحسب شهر شهر"],
  Books_statements: ["Profit and position", "ربحنا وشو عنا"],
  Books_statements_hint: ["Profit, what we own and owe, and sales tax", "الربح، وشو إلنا وشو علينا، وضريبة المبيعات"],
  Books_journal: ["All transactions", "كل الحركات"],
  Books_journal_hint: ["What happened, with whom, and how much", "شو صار، ومع مين، وبكم"],
  Books_manual: ["Corrections by the accountant", "تصحيح بإيد المحاسب"],
  Books_manual_hint: ["Written by one person, approved by another", "واحد بيكتبها، وواحد ثاني بيوافق عليها"],
  Books_assets: ["Things we own", "أغراض المعرض"],
  Books_assets_hint: ["Equipment, computers and furniture", "عدّة وكمبيوترات وأثاث"],
  Books_partners: ["Partners", "حصص الشركاء"],
  Books_partners_hint: ["What each partner put in and took out", "شو حط كل شريك وشو سحب"],
  Books_setup: ["Opening balances and accounts", "أرصدة أول يوم والحسابات"],
  Books_setup_hint: ["What you started with, and the list of accounts", "شو كان معك بالبداية، وقائمة الحسابات"],

  // What was read, on a door
  BooksDoorLate: ["{amount}, of which {late} is late", "{amount}، منها {late} متأخرة"],
  BooksDoorSetup: ["All the basic accounts are ready", "كل الحسابات الأساسية جاهزة"],
  BooksDoorNoCheques: ["None is dated within a week", "ما في شيك موعده خلال أسبوع"],

  // On the bank page
  BooksCountElsewhere: ["Counting the cash is on its own page:", "عدّ الصندوق إله صفحة لحاله:"],
});

export const accountingFrontEn = accountingFrontMessages.en;
export const accountingFrontAr = accountingFrontMessages.ar;
