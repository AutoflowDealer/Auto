import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The page of cheques (SCRUM-1207). A `_one`/`_two`/`_few`/`_other` family is read through `counted`; [brackets] mark
 * the coloured words of a headline. "Cleared" is said only of a cheque that the bank has paid.
 */
const accountingChequesMessages = defineBilingualMessages({
  ChequesTitle: ["Cheques", "الشيكات"],
  ChequesNote: ["Every cheque we hold, and when its day comes", "كل شيك معنا، وإيمتى موعده"],
  ChequesNew: ["We got a cheque", "استلمنا شيك"],

  // The sentence at the top
  ChequesReading: ["Reading the cheques", "عم نقرأ الشيكات"],
  ChequesUnread: ["We could not read the cheques in hand.", "ما قدرنا نقرأ الشيكات اللي معنا."],
  ChequesNone: ["There is no cheque in hand.", "ما معنا ولا شيك."],
  ChequesNoneNote: ["When a customer pays by cheque, it shows here with its date.", "لما عميل يدفع بشيك، بيبيّن هون مع موعده."],
  ChequesHeld_one: ["You have 1 cheque.", "معك شيك واحد."],
  ChequesHeld_two: ["You have 2 cheques.", "معك شيكين."],
  ChequesHeld_few: ["You have {n} cheques.", "معك {n} شيكات."],
  ChequesHeld_other: ["You have {n} cheques.", "معك {n} شيك."],
  ChequesHeldMore: ["You have at least {n} cheques.", "عدد الشيكات اللي معك {n} على الأقل."],
  ChequesDueOnly: ["[Its day has come]: {amount}.", "[إجا موعده]: {amount}."],
  ChequesDue_one: ["[One is dated today or earlier]: {amount}.", "[واحد إجا موعده]: {amount}."],
  ChequesDue_two: ["[Two are dated today or earlier]: {amount}.", "[اثنين إجا موعدهم]: {amount}."],
  ChequesDue_few: ["[{n} are dated today or earlier]: {amount}.", "[{n} إجا موعدهم]: {amount}."],
  ChequesDue_other: ["[{n} are dated today or earlier]: {amount}.", "[{n} إجا موعدهم]: {amount}."],
  ChequesDueMore: ["[At least {n} are dated today or earlier]: {amount}.", "[{n} على الأقل إجا موعدهم]: {amount}."],
  // Beside cheques that go back to their customer, only those for the bank are counted.
  ChequesBankDue_one: ["[One of them goes to the bank]: {amount}.", "[واحد منهم للبنك]: {amount}."],
  ChequesBankDue_two: ["[Two of them go to the bank]: {amount}.", "[اثنين منهم للبنك]: {amount}."],
  ChequesBankDue_few: ["[{n} of them go to the bank]: {amount}.", "[{n} منهم للبنك]: {amount}."],
  ChequesBankDue_other: ["[{n} of them go to the bank]: {amount}.", "[{n} منهم للبنك]: {amount}."],
  ChequesBankDueMore: ["[At least {n} of them for the bank]: {amount}.", "[{n} منهم على الأقل للبنك]: {amount}."],
  ChequesNext: ["The next date is {day}: {amount}.", "أقرب موعد {day}: {amount}."],
  ChequesNextSoFar: ["The earliest date we read so far is {day}: {amount}.", "أقرب موعد قرأناه لهلأ {day}: {amount}."],
  ChequesForBank: ["To take to the bank today", "لازم ينحطوا بالبنك اليوم"],
  ChequesCalm: ["Nothing for the bank today", "ما في شي للبنك اليوم"],
  ChequesBack_one: ["1 cheque came back from the bank", "شيك واحد رجع من البنك"],
  ChequesBack_two: ["2 cheques came back from the bank", "شيكين رجعوا من البنك"],
  ChequesBack_few: ["{n} cheques came back from the bank", "{n} شيكات رجعت من البنك"],
  ChequesBack_other: ["{n} cheques came back from the bank", "{n} شيك رجع من البنك"],
  ChequesBackMore: ["Cheques that came back from the bank: at least {n}","شيكات رجعت من البنك: {n} على الأقل"],
  ChequesBackReading: ["Still checking whether any came back", "لسا عم نشوف إذا رجع شي"],
  ChequesBackUnread: ["We could not check whether any came back", "ما قدرنا نعرف إذا رجع شي"],
  ChequesGoBack_one: ["1 of them is for a cancelled sale and goes back to the customer", "واحد منهم لبيعة ملغية، ولازم يرجع للعميل"],
  ChequesGoBack_two: ["2 of them are for cancelled sales and go back to the customer", "اثنين منهم لبيعات ملغية، ولازم يرجعوا للعميل"],
  ChequesGoBack_few: ["{n} of them are for cancelled sales and go back to the customer", "{n} منهم لبيعات ملغية، ولازم يرجعوا للعميل"],
  ChequesGoBack_other: ["{n} of them are for cancelled sales and go back to the customer", "{n} منهم لبيعات ملغية، ولازم يرجعوا للعميل"],
  ChequesStart: ["I deposited the cheque of {name}", "حطيت شيك {name} بالبنك"],

  // The week under it
  ChequesWeek: ["Cheques in hand, by the date on them", "الشيكات اللي معنا، حسب موعدها"],
  ChequesToday: ["Today", "اليوم"],
  ChequesDayNone: ["None", "ما في"],
  ChequesDayUnread: ["Not known", "مش معروف"],

  // Amounts
  ChequesNoAmount: ["Amount not confirmed", "المبلغ مش مؤكد"],
  ChequesNoSum: ["amount not confirmed", "المبلغ مش مؤكد"],
  ChequesPlus: [" and ", " و "],

  // The groups
  ChequesSearch: ["Search by name or cheque number", "دوّر بالاسم أو رقم الشيك"],
  ChequesFilter: ["Which cheques", "أي شيكات"],
  ChequesShow_all:["All", "الكل"],
  ChequesShow_due: ["Today", "اليوم"],
  ChequesShow_back: ["Came back", "رجعت"],
  ChequesShow_bank: ["At the bank", "بالبنك"],
  ChequesShow_next: ["Coming up", "جاية"],
  ChequesGroup_due: ["Today and earlier", "اليوم وقبل"],
  ChequesGroup_back: ["Came back from the bank", "رجعت من البنك"],
  ChequesGroup_bank: ["At the bank", "بالبنك"],
  ChequesGroup_next: ["Coming up", "جاية"],
  ChequesGroupReading_back: ["Reading the cheques that came back", "عم نقرأ الشيكات اللي رجعت"],
  ChequesGroupReading_bank: ["Reading the cheques at the bank", "عم نقرأ الشيكات اللي بالبنك"],
  ChequesGroupFailed_back: ["We could not read the cheques that came back.", "ما قدرنا نقرأ الشيكات اللي رجعت."],
  ChequesGroupFailed_bank: ["We could not read the cheques at the bank.", "ما قدرنا نقرأ الشيكات اللي بالبنك."],
  ChequesMore: ["There are more cheques that were not read yet.", "في شيكات كمان ما انقرأت لسا."],
  ChequesNoMatch: ["No cheque shown here has that name or number.", "ما في شيك هون بهالاسم أو الرقم."],
  ChequesSearchPart: ["Some cheques were not read, so they were not searched.", "في شيكات ما انقرأت، فما دوّرنا فيها."],

  // Where a cheque is
  ChequesDatedToday: ["Dated today", "موعده اليوم"],
  ChequesDated: ["Dated {day}", "موعده {day}"],
  ChequesPassed_one: ["Its date passed 1 day ago", "مرق موعده من يوم"],
  ChequesPassed_two: ["Its date passed 2 days ago", "مرق موعده من يومين"],
  ChequesPassed_few: ["Its date passed {n} days ago", "مرق موعده من {n} أيام"],
  ChequesPassed_other: ["Its date passed {n} days ago", "مرق موعده من {n} يوم"],
  ChequesAtBank: ["At the bank, not cleared yet", "بالبنك، لسا ما انصرف"],
  ChequesAtBankOn: ["At the bank since {day}", "بالبنك من {day}"],
  ChequesCameBack: ["Came back from the bank", "رجع من البنك"],
  ChequesCameBackOn: ["Came back on {day}", "رجع يوم {day}"],
  ChequesCleared: ["Cleared", "انصرف"],
  ChequesClearedOn: ["Cleared on {day}", "انصرف يوم {day}"],
  ChequesReplaced: ["Replaced", "تبدّل"],
  ChequesCancelled: ["Cancelled", "ملغي"],
  ChequesCancelledOn: ["Cancelled on {day}", "انلغى يوم {day}"],
  ChequesUnconfirmed: ["The last step is still being saved. It is not confirmed yet.", "آخر خطوة لسا عم تنحفظ، ولسا ما تأكدت."],

  // One cheque, opened
  ChequesFinance: ["Finance company cheque", "شيك شركة تمويل"],
  ChequesFinanceRule: ["It clears from its deal, not from here.", "بينصرف من صفقته، مش من هون."],
  ChequesField_bank: ["Bank", "البنك"],
  ChequesField_number: ["Cheque number", "رقم الشيك"],
  ChequesField_date: ["Date on the cheque", "التاريخ اللي عالشيك"],
  ChequesField_deposited: ["Deposited", "انحط بالبنك"],
  ChequesField_returned: ["Came back", "رجع"],
  ChequesField_reason: ["Why it came back", "ليش رجع"],
  ChequesField_drawer: ["Written by", "كاتب الشيك"],
  ChequesField_noDrawer: ["Not confirmed", "مش مؤكد"],
  ChequesField_recorded: ["Figure on record, not confirmed", "الرقم المسجّل، مش مؤكد"],
  ChequesField_notes: ["Notes", "ملاحظات"],
  ChequesDo_deposit: ["I deposited it", "حطيته بالبنك"],
  ChequesDo_clear: ["It cleared", "انصرف"],
  ChequesDo_return: ["It came back", "رجع من البنك"],
  ChequesDo_replace: ["They replaced it", "بدّله العميل"],
  // The page it opens is the one of all debts, not this customer's.
  ChequesDebts: ["See everyone who owes us", "شوف كل اللي عليهم إلنا"],

  // The window of a deposit
  ChequesDepositTitle: ["Did you deposit this cheque?", "حطيت هالشيك بالبنك؟"],
  ChequesDepositWhat: [
    "Our balance does not go up now, and the amount is still owed to us, until the bank clears the cheque.",
    "رصيدنا ما بيزيد هلأ، والمبلغ بيضل دين إلنا، لحد ما البنك يصرف الشيك.",
  ],
  ChequesDepositDo: ["Yes, I deposited it", "أه، حطيته"],

  // The window of a replacement
  ChequesCurrencyReading: ["Checking the currency", "عم نشوف العملة"],
  ChequesCurrencyFailed: [
    "We could not read the currency of the dealership, so the replacement cannot be recorded yet.",
    "ما قدرنا نقرأ عملة المعرض، فما بنقدر نسجّل الشيك البديل لسا.",
  ],

  // The end of the page
  ChequesOther: ["Other cheques", "شيكات ثانية"],
  ChequesOtherHint: ["By status, with the cleared, replaced and cancelled ones", "حسب حالتها، ومعها المصروفة والمبدّلة والملغية"],
  ChequesStatus: ["Status of the cheque", "حالة الشيك"],
  ChequesStatus_CLEARED: ["Cleared", "انصرفت"],
  ChequesStatus_REPLACED: ["Replaced", "تبدّلت"],
  ChequesStatus_CANCELLED: ["Cancelled", "ملغية"],
  ChequesStatus_HELD: ["In hand", "معنا"],
  ChequesStatus_DEPOSITED: ["At the bank", "بالبنك"],
  ChequesStatus_RETURNED: ["Came back", "رجعت"],
  ChequesOtherReading: ["Reading the cheques", "عم نقرأ الشيكات"],
  ChequesOtherNone: ["No cheque has this status.", "ما في شيك بهالحالة."],
  ChequesOtherFailed: ["We could not read these cheques.", "ما قدرنا نقرأ هالشيكات."],
  ChequesClearedBackOff: [
    "Recording that a cheque came back after it cleared is not available during the pilot.",
    "تسجيل رجوع شيك بعد ما انصرف مش متاح بالمرحلة التجريبية.",
  ],
});

export const accountingChequesEn = accountingChequesMessages.en;
export const accountingChequesAr = accountingChequesMessages.ar;
