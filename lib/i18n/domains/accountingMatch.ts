import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The page that matches a bank statement (SCRUM-1207). A `_one`/`_two`/`_few`/`_other` family is read through
 * `counted`; [brackets] mark the coloured words of a headline.
 */
const accountingMatchMessages = defineBilingualMessages({
  MatchTitle: ["Match the bank statement", "مطابقة كشف البنك"],
  MatchNote: ["Every line at the bank should have a movement here", "كل سطر عند البنك لازم يكون إله حركة عنا"],
  MatchUpload: ["Upload a statement", "ارفع كشف"],

  // The sentence at the top
  MatchReading: ["Reading the statement", "عم نقرأ الكشف"],
  MatchUnread: ["We could not read [the statement].", "ما قدرنا نقرأ [الكشف]."],
  MatchNoBank: ["Choose [one account] to match statements on.", "اختار [حساب واحد] لمطابقة الكشف عليه."],
  MatchNoBankView: ["[No account] is chosen for matching yet.", "[ما في حساب] مختار للمطابقة لسا."],
  MatchNoBankNote: ["The accountant chooses it in cash and banks.", "المحاسب بيختاره من صفحة الصندوق والبنوك."],
  MatchEmpty: ["There is [no statement] for {bank} yet.", "ما في [كشف] مرفوع لحساب {bank} لسا."],
  MatchEmptyNote: [
    "Download the statement from your bank as Excel or CSV and upload it here. We find the matching movement for each line.",
    "نزّل الكشف من موقع البنك كملف إكسل أو CSV، وارفعه هون. بنلاقيلك الحركة المقابلة لكل سطر.",
  ],
  MatchEmptyView: ["The accountant uploads it.", "المحاسب هو اللي بيرفعه."],
  MatchYourTurn: ["Your turn", "الدور عليك"],
  MatchTheirTurn: ["Needed from the accountant", "مطلوب من المحاسب"],
  MatchLeft_one: ["At {bank}, [one line] is left.", "باقي [سطر واحد] عند {bank}."],
  MatchLeft_two: ["At {bank}, [two lines] are left.", "باقي [سطرين] عند {bank}."],
  MatchLeft_few: ["At {bank}, [{word} lines] are left.", "باقي [{n} سطور] عند {bank}."],
  MatchLeft_other: ["At {bank}, [{word} lines] are left.", "باقي [{n} سطر] عند {bank}."],
  MatchCalm: ["Nothing is needed now", "ما في شي مطلوب هلأ"],
  MatchAllDone: ["Every line at {bank} is [matched].", "كل سطور {bank} [متطابقة]."],
  MatchAllSettled: ["Every line at {bank} is [matched or skipped].", "كل سطور {bank} [متطابقة أو متروكة بسبب]."],
  MatchProgress: ["{done} of {all} matched", "{done} من {all} متطابقة"],
  MatchNext: ["Match the next line", "طابق السطر الجاي"],

  // The lines that are left
  MatchToDo: ["Not matched yet", "لسا ما تطابقت"],
  MatchFoundOne: ["One found", "لقينا وحدة"],
  MatchFound_two: ["Two found", "لقينا ثنتين"],
  MatchFound_few: ["{n} found", "لقينا {n}"],
  MatchFound_other: ["{n} found", "لقينا {n}"],
  MatchFoundMost: ["{n} or more found", "لقينا {n} أو أكثر"],
  MatchFoundNone: ["None found", "ما لقينا حركة"],
  MatchFoundNoneWhy: [
    "No movement of ours that is free to match has this amount near that day",
    "ما في عنا حركة متاحة للمطابقة بهالمبلغ قريبة من هاليوم",
  ],
  MatchLooking: ["Looking for ours", "عم ندوّر على حركتنا"],
  MatchNotLooked: ["We could not look for ours", "ما قدرنا ندوّر على حركتنا"],
  MatchOurs: ["Ours: {memo}, {day}", "عنا: {memo}، {day}"],
  MatchNoMemo: ["A movement with no description", "حركة بدون بيان"],
  MatchNoText: ["A line with no description", "سطر بدون بيان"],
  MatchDoOne: ["Same one, match it", "نفسها، طابقها"],
  MatchDoPick: ["Choose one", "اختار وحدة"],
  MatchDoSkip: ["Skip it with a reason", "اتركه مع سبب"],
  MatchMore: ["Show {n} more", "شوف كمان {n}"],

  // The closed rows
  MatchDone: ["Matched", "تطابقت"],
  MatchSkipped: ["Skipped", "انتركت"],
  MatchLines_one: ["1 line", "سطر واحد"],
  MatchLines_two: ["2 lines", "سطرين"],
  MatchLines_few: ["{n} lines", "{n} سطور"],
  MatchLines_other: ["{n} lines", "{n} سطر"],
  MatchDoUndo: ["Undo the match", "فك المطابقة"],
  MatchReturned: ["A returned deposit refund", "ردّ عربون رجع من البنك"],
  MatchReason: ["Why: {reason}", "السبب: {reason}"],

  // Matching one line
  MatchOneTitle: ["Is it the same one?", "نفس الحركة؟"],
  MatchPickTitle: ["Which of our movements is it?", "أي حركة عنا هي نفسها؟"],
  MatchAtBank: ["At the bank", "عند البنك"],
  MatchAtUs: ["Ours", "عنا"],
  MatchAmount: ["Amount", "المبلغ"],
  MatchBankDay: ["Day at the bank", "يومها عند البنك"],
  MatchOurDay: ["Our day", "يومها عنا"],
  MatchNoChange: ["Matching does not change any balance.", "المطابقة ما بتغيّر أي رصيد."],
  MatchPickHint: [
    "They all have the same amount as the line. The nearest comes first. If none is right, go back.",
    "كلها بنفس مبلغ السطر، والأقرب أول وحدة. إذا ما في وحدة صح، ارجع.",
  ],
  MatchPickMost: ["These are the {n} nearest, and there may be others.", "هدول أقرب {n}، وممكن يكون في غيرهم."],
  MatchPickAlike: ["{n} of {all}", "{n} من {all}"],
  MatchPickSame: [
    "The numbered ones look the same. Our records show nothing here to tell them apart.",
    "اللي عليهم أرقام متشابهين، وما في عنا هون شي يفرّق بينهم.",
  ],
  MatchNeedPick: ["Choose the movement.", "اختار الحركة."],
  MatchDo: ["Match it", "طابقها"],
  MatchWasDone: ["The line was matched.", "تطابق السطر."],

  // Skipping, and undoing
  MatchSkipTitle: ["Skip the line", "اترك السطر"],
  MatchSkipNote: [
    "The line stays on the statement with your reason. The difference with the bank does not go away by itself.",
    "السطر بيضل بالكشف ومعه السبب. الفرق مع البنك ما بيروح لحاله.",
  ],
  MatchSkipWhy: ["Why?", "ليش؟"],
  MatchNeedWhy: ["Write the reason.", "اكتب السبب."],
  MatchSkipDo: ["Skip it", "اتركه"],
  MatchWasSkipped: ["Skipped, with the reason kept.", "انترك السطر، والسبب محفوظ."],
  MatchUndoTitle: ["Undo a match", "فك المطابقة"],
  MatchUndoNote: [
    "The line goes back to “not matched yet”. No balance changes.",
    "السطر بيرجع لقائمة «لسا ما تطابقت». ما بيتغيّر أي رصيد.",
  ],
  MatchUndoDo: ["Undo it", "فكّها"],
  MatchWasUndone: ["The match was undone.", "انفكت المطابقة."],
  MatchUndoUnread: [
    "We cannot read the statement right now, so the match was not undone. Try again shortly.",
    "مش قادرين نقرأ الكشف هلأ، عشان هيك ما فكّينا المطابقة. جرّب كمان شوي.",
  ],
  MatchMoved: [
    "This changed while the window was open. Close it and look again.",
    "تغيّر هالشي والشباك مفتوح. سكّره وشوف من جديد.",
  ],

  // Uploading
  MatchFileTitle: ["Upload a statement of {bank}", "ارفع كشف {bank}"],
  MatchFile: ["The file (Excel or CSV)", "الملف (إكسل أو CSV)"],
  MatchFileHint: ["You see the lines before they are saved.", "بتشوف السطور قبل ما تنحفظ."],
  MatchFileKept: ["We read {name}", "قرأنا {name}"],
  MatchFileBad: [
    "We could not read this file. Choose an .xlsx or .csv file.",
    "ما قدرنا نقرأ هالملف. اختار ملف .xlsx أو .csv.",
  ],
  MatchFileOpening: ["Reading the file", "عم نقرأ الملف"],
  MatchNeedFile: ["Choose the file.", "اختار الملف."],
  MatchHeadings: ["Is the first row headings?", "أول سطر عناوين؟"],
  MatchYes: ["Yes", "آه"],
  MatchNo: ["No", "لأ"],
  MatchDateColumn: ["Which column is the date?", "وين عمود التاريخ؟"],
  MatchTextColumn: ["Which column is the description?", "وين عمود البيان؟"],
  MatchAmountColumn: ["Which column is the amount?", "وين عمود المبلغ؟"],
  MatchColumn: ["Column {n}", "العمود {n}"],
  MatchChooseColumn: ["Choose a column", "اختار عمود"],
  MatchNeedDate: ["Choose the date column.", "اختار عمود التاريخ."],
  MatchNeedText: ["Choose the description column.", "اختار عمود البيان."],
  MatchNeedAmount: ["Choose the amount column.", "اختار عمود المبلغ."],
  MatchPreview: ["How we read it", "هيك قرأناه"],
  MatchPreviewFirst: ["The first {n} lines as we read them", "أول {n} سطور مثل ما قرأناها"],
  MatchCheckDays: ["Check that the days are right before you upload.", "تأكد إن الأيام صح قبل ما ترفعه."],
  MatchNoneRead: [
    "We could not read a date and an amount on any line. Check the columns.",
    "ما قدرنا نقرأ تاريخ ومبلغ بأي سطر. شوف الأعمدة.",
  ],
  MatchWillAdd_one: ["1 line will be uploaded.", "رح ينرفع سطر واحد."],
  MatchWillAdd_two: ["2 lines will be uploaded.", "رح ينرفع سطرين."],
  MatchWillAdd_few: ["{n} lines will be uploaded.", "رح ينرفع {n} سطور."],
  MatchWillAdd_other: ["{n} lines will be uploaded.", "رح ينرفع {n} سطر."],
  MatchUnreadLines_one: ["1 line has no date or amount we can read, and is left out.", "سطر واحد ما قدرنا نقرأ تاريخه أو مبلغه، ومش رح ينرفع."],
  MatchUnreadLines_two: ["2 lines have no date or amount we can read, and are left out.", "سطرين ما قدرنا نقرأ تاريخهم أو مبلغهم، ومش رح ينرفعوا."],
  MatchUnreadLines_few: ["{n} lines have no date or amount we can read, and are left out.", "{n} سطور ما قدرنا نقرأ تاريخهم أو مبلغهم، ومش رح ينرفعوا."],
  MatchUnreadLines_other: ["{n} lines have no date or amount we can read, and are left out.", "{n} سطر ما قدرنا نقرأ تاريخهم أو مبلغهم، ومش رح ينرفعوا."],
  MatchBlankLines_one: ["1 line has an empty amount and will be uploaded as zero. Check the amount column.", "سطر واحد خانة مبلغه فاضية، ورح ينرفع صفر. شوف عمود المبلغ."],
  MatchBlankLines_two: ["2 lines have an empty amount and will be uploaded as zero. Check the amount column.", "سطرين خانة مبلغهم فاضية، ورح ينرفعوا صفر. شوف عمود المبلغ."],
  MatchBlankLines_few: ["{n} lines have an empty amount and will be uploaded as zero. Check the amount column.", "{n} سطور خانة مبلغهم فاضية، ورح ينرفعوا صفر. شوف عمود المبلغ."],
  MatchBlankLines_other: ["{n} lines have an empty amount and will be uploaded as zero. Check the amount column.", "{n} سطر خانة مبلغهم فاضية، ورح ينرفعوا صفر. شوف عمود المبلغ."],
  MatchSameLines_one: ["1 of them is already here. Uploading adds it again.", "منهم سطر موجود هون من قبل. إذا رفعته بينضاف مرة ثانية."],
  MatchSameLines_two: ["2 of them are already here. Uploading adds them again.", "منهم سطرين موجودين هون من قبل. إذا رفعتهم بينضافوا مرة ثانية."],
  MatchSameLines_few: ["{n} of them are already here. Uploading adds them again.", "منهم {n} سطور موجودة هون من قبل. إذا رفعتها بتنضاف مرة ثانية."],
  MatchSameLines_other: ["{n} of them are already here. Uploading adds them again.", "منهم {n} سطر موجودة هون من قبل. إذا رفعتها بتنضاف مرة ثانية."],
  MatchUploadDo: ["Upload it", "ارفعه"],
  MatchUploadLost: [
    "The lines may be here already. Close the window and look at the list before you upload again.",
    "ممكن السطور تكون وصلت. سكّر الشباك وشوف القائمة قبل ما ترفعه مرة ثانية.",
  ],
  MatchWasUploaded_one: ["1 line was uploaded.", "انرفع سطر واحد."],
  MatchWasUploaded_two: ["2 lines were uploaded.", "انرفع سطرين."],
  MatchWasUploaded_few: ["{n} lines were uploaded.", "انرفع {n} سطور."],
  MatchWasUploaded_other: ["{n} lines were uploaded.", "انرفع {n} سطر."],

  // An archived customer's returned refund
  MatchRefundUnread: ["We could not check this refund.", "ما قدرنا نشوف هالردّ."],
});
export const accountingMatchEn = accountingMatchMessages.en;
export const accountingMatchAr = accountingMatchMessages.ar;
