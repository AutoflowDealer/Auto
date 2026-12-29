import { defineBilingualMessages } from "../defineBilingualMessages";

/** The partners page (SCRUM-1207). [Brackets] mark the coloured words of a headline. */
const accountingPartnersMessages = defineBilingualMessages({
  PartnersTitle: ["Partners", "حصص الشركاء"],
  PartnersNote: ["What each partner put in and took out", "كم حط كل شريك وكم سحب"],
  PartnersAdd: ["Add a partner", "ضيف شريك"],

  // The sentence at the top
  PartnersReading: ["Checking what the partners have in", "عم نشوف حصص الشركاء"],
  PartnersUnread: ["We could not check [the partners].", "ما قدرنا نشوف [حصص الشركاء]."],
  PartnersOneIn: ["{name} has [{amount}] in the business.", "حصة {name} بالمعرض [{amount}]."],
  PartnersAllIn: ["The partners have [{amount}] in the business.", "حصص الشركاء بالمعرض [{amount}]."],
  PartnersOneBelow: ["The share of {name} is [below zero]: {amount}.", "حصة {name} [تحت الصفر]: {amount}."],
  PartnersAllBelow: ["Together, the shares are [below zero]: {amount}.", "مجموع حصص الشركاء [تحت الصفر]: {amount}."],
  PartnersUnsure: ["We are [not certain] of the share of {names}.", "[مش أكيدين] من حصة {names}."],
  PartnersUnsureMany: ["We are [not certain] of some of the shares.", "[مش أكيدين] من حصص بعض الشركاء."],
  PartnersUnsureNote: ["So we show no total.", "عشان هيك ما كتبنا مجموع."],
  PartnersNotAll: ["There are [more partners] than the list shows so far.", "في [شركاء أكثر] من اللي طالعين بالقائمة لهلأ."],
  PartnersNoSum: ["We could not work out [the total].", "ما قدرنا نحسب [المجموع]."],
  PartnersNoSumNote: ["Each share below is right. Only their sum is missing.", "كل حصة تحت مزبوطة. بس المجموع ناقص."],
  PartnersNone: ["[No partners] are recorded.", "[ما في شركاء] مسجّلين."],
  PartnersNoneNote: ["Add each partner and what they put in on day one.", "ضيف كل شريك وكم حط أول يوم."],

  // Each partner
  PartnersUnknown: ["Not known", "مش معروف"],
  PartnersNotCertain: ["Not certain", "مش أكيد"],
  PartnersWhyUnsure: [
    "An old movement or the first-day balance cannot be confirmed. Nothing can be recorded for this partner until the accountant reviews it.",
    "في حركة قديمة أو رصيد أول يوم ما بنقدر نتأكد منه. ما بينسجّل إشي لهالشريك لحد ما المحاسب يراجعه.",
  ],
  PartnersOld: ["Includes a balance from before the upgrade.", "داخل فيها رصيد من قبل تحديث النظام."],
  PartnersMovesReading: ["Reading the movements", "عم نقرأ الحركات"],
  PartnersMovesUnread: ["We could not read the movements.", "ما قدرنا نقرأ الحركات."],
  PartnersNoMoves: ["No movements are recorded.", "ما في حركات مسجّلة."],
  PartnersPutIn: ["Put in", "انحط"],
  PartnersTookOut: ["Took out", "انسحب"],
  PartnersProfit: ["Share of profit", "حصة من الربح"],
  PartnersBefore: ["Before these movements", "قبل هالحركات"],
  PartnersNow: ["In now", "الحصة هلأ"],
  PartnersOlder: ["Show the older ones", "شوف الأقدم"],
  PartnersMore: ["Show more partners", "شوف شركاء كمان"],
  PartnersMoreReading: ["Reading more", "عم نقرأ كمان"],

  // Where the money goes to or comes from
  PartnersCash: ["Cash", "كاش"],
  PartnersTransfer: ["Bank transfer", "تحويل بنكي"],
  PartnersCheque: ["Cheque", "شيك"],
  PartnersCard: ["Card", "بطاقة"],
  PartnersToBox: ["the cash box", "الصندوق"],
  PartnersToCheques: ["the cheques we hold", "الشيكات اللي معنا"],
  PartnersIntoBank: ["Into which bank account?", "على أي حساب بنك؟"],
  PartnersFromBank: ["From which bank account?", "من أي حساب بنك؟"],
  PartnersChooseBank: ["Choose the account", "اختار الحساب"],
  PartnersNeedBank: ["Choose the bank account.", "اختار حساب البنك."],
  PartnersBanksReading: ["Reading the bank accounts", "عم نقرأ حسابات البنوك"],
  PartnersBanksUnread: ["We could not read the bank accounts.", "ما قدرنا نقرأ حسابات البنوك."],
  PartnersNoBank: [
    "There is no active bank account in {currency}. Add one in cash and banks first.",
    "ما في حساب بنك شغّال بعملة {currency}. ضيف واحد من صفحة الصندوق والبنوك بالأول.",
  ],
  PartnersManyBanks: [
    "There are too many bank accounts to list. Stop the ones you do not use in cash and banks.",
    "حسابات البنوك كثيرة وما بنقدر نعرضها. وقّف اللي ما بتستعملها من صفحة الصندوق والبنوك.",
  ],

  // Putting money in, and taking it out
  PartnersDoPut: ["Put money in", "حط مبلغ"],
  PartnersDoTake: ["Took money out", "سحب مبلغ"],
  PartnersPutTitle: ["{name} puts money in", "مبلغ لحصة {name}"],
  PartnersTakeTitle: ["{name} took money out", "سحب من حصة {name}"],
  PartnersHowMuch: ["How much?", "كم؟"],
  PartnersHowPut: ["How did it come?", "كيف وصل؟"],
  PartnersHowTook: ["How was it paid?", "كيف اندفع؟"],
  PartnersNotes: ["Notes", "ملاحظات"],
  PartnersNeedAmount: ["Write an amount above zero.", "اكتب مبلغ أكبر من صفر."],
  PartnersNoCurrency: [
    "We could not read the dealership's currency, so an amount cannot be recorded now.",
    "ما قدرنا نقرأ عملة المعرض، فما بينسجّل مبلغ هلأ.",
  ],
  PartnersNeedMethod: ["Choose how.", "اختار كيف."],
  PartnersTooMuch: ["That is more than the share, {amount}.", "هاد أكثر من الحصة، {amount}."],
  PartnersReview: ["Review", "راجع"],
  PartnersChange: ["Change it", "غيّر"],
  PartnersPutEffect: [
    "{amount} goes into {place}. By our latest figure the share becomes {share}. It is not profit.",
    "{amount} بتنزل على {place}. الحصة حسب آخر رقم عنا بتصير {share}. ما بتنحسب ربح.",
  ],
  PartnersTakeEffect: [
    "{amount} leaves {place}. By our latest figure the share becomes {share}. It is not an expense, so profit does not change.",
    "{amount} بتطلع من {place}. الحصة حسب آخر رقم عنا بتصير {share}. مش مصروف، فالربح ما بيتغيّر.",
  ],
  PartnersNoUndo: ["It cannot be undone from this page, so check the figure.", "ما في إرجاع من هالصفحة، فتأكد من الرقم."],
  PartnersPutDo: ["Record it", "سجّل المبلغ"],
  PartnersTakeDo: ["Record it", "سجّل السحب"],
  PartnersPutDone: ["The money put in is recorded.", "انسجّل المبلغ."],
  PartnersTakeDone: ["The money taken out is recorded.", "انسجّل السحب."],
  PartnersMoved: [
    "The share changed while the window was open. Nothing was recorded. Look at the new figures.",
    "الحصة تغيّرت والشباك مفتوح. ما انسجّل إشي. شوف الأرقام الجديدة.",
  ],
  PartnersGone: [
    "Nothing can be recorded for this partner now. Close the window and look again.",
    "ما بينسجّل إشي لهالشريك هلأ. سكّر الشباك وشوف من جديد.",
  ],
  PartnersCannotCheck: [
    "We could not check the share now, so nothing was recorded. Try again.",
    "ما قدرنا نتأكد من الحصة هلأ، فما انسجّل إشي. جرّب كمان مرة.",
  ],
  PartnersLostAnswer: [
    "No answer came, so we do not know whether it was recorded. Press again with nothing changed: it is not recorded twice.",
    "ما وصلنا جواب، فمش عارفين إذا انسجّل. اكبس كمان مرة بدون ما تغيّر إشي: ما بينسجّل مرتين.",
  ],
  PartnersLostBefore: [
    "An earlier try got no answer. Look at the movements before you record something else.",
    "في محاولة قبل هاي ما وصل جوابها. شوف الحركات قبل ما تسجّل إشي ثاني.",
  ],

  // A new partner
  PartnersName: ["Name", "الاسم"],
  PartnersNeedName: ["Write the name.", "اكتب الاسم."],
  PartnersAskNow: ["Did they put money in now?", "في مبلغ انحط هلأ؟"],
  PartnersYes: ["Yes", "آه"],
  PartnersNo: ["No", "لأ"],
  PartnersNeedAnswer: ["Choose yes or no.", "اختار آه أو لأ."],
  PartnersAddEffect: [
    "{amount} goes into {place} and becomes the share of {name}. It is not profit.",
    "{amount} بتنزل على {place} وبتصير حصة {name}. ما بتنحسب ربح.",
  ],
  PartnersAddEmpty: ["{name} is added without money.", "بينضاف {name} بدون مبلغ."],
  PartnersAddNoUndo: ["It cannot be undone from this page, so check the name.", "ما في إرجاع من هالصفحة، فتأكد من الاسم."],
  PartnersAddDo: ["Add the partner", "ضيف الشريك"],
  PartnersAddDone: ["The partner is added.", "انضاف الشريك."],

  // Sharing out profit
  PartnersShareOut: ["Sharing out profit", "توزيع الأرباح"],
  PartnersShareOff: ["Switched off for now", "موقّف لهلأ"],
  PartnersShareNote: [
    "Do not record it as money taken out: that lowers the partner's share, not the profit.",
    "لا تسجّله كسحب عادي، لأنه بينقص من حصة الشريك بدل ما ينقص من الربح.",
  ],

  // What was spent before the opening, taken off for management only
  PartnersOldTitle: ["Profit that could be shared", "الربح اللي ممكن يتوزع"],
  PartnersOldInfo: ["For information only", "للاطلاع بس"],
  PartnersOldNote: [
    "On paper only: it does not change the books or move cash, and it does not open sharing out profit.",
    "على الورق بس: ما بتغيّر الدفاتر ولا بتحرّك كاش، وما بتفتح توزيع الأرباح.",
  ],
  PartnersOldReading: ["Checking the old settlement", "عم نشوف التسوية القديمة"],
  PartnersOldUnread: ["We could not check the old settlement.", "ما قدرنا نشوف التسوية القديمة."],
  PartnersOldNone: ["No old settlement is recorded.", "ما في تسوية قديمة مسجّلة."],
  PartnersOldRefused: ["No old settlement is in force. The last one was refused.", "ما في تسوية قديمة سارية. آخر وحدة انرفضت."],
  PartnersOldWaits: ["An old settlement is waiting for approval.", "في تسوية قديمة ناطرة موافقة."],
  PartnersOldNoStart: [
    "It needs the first-day balances recorded, in a currency we know.",
    "لازم تكون أرصدة أول يوم مسجّلة، بعملة بنعرفها.",
  ],
  PartnersOldNet: ["Net profit in the books", "صافي الربح بالدفاتر"],
  PartnersOldOff: ["Taken off for old costs", "انخصم عن مصاريف قديمة"],
  PartnersOldLeft: ["Could be shared", "ممكن يتوزع"],
  PartnersOldThrough: ["From {start} to {end}.", "من {start} لـ {end}."],
  PartnersOldPart: ["Part {number}: {month}", "جزء {number}: {month}"],
  PartnersOldWhen: [
    "After approval each part counts in its own month, but never before the month of approval. If the books cannot take that month, the part counts in the first later month they can take.",
    "بعد الموافقة كل جزء بينحسب بشهره، بس مش قبل شهر الموافقة. وإذا الدفاتر ما بتقدر تقبل هالشهر، بينحسب الجزء بأول شهر بعده بتقدر تقبله.",
  ],
  PartnersOldTaken: ["Taken off in {month}", "انخصم بشهر {month}"],
  PartnersOldLater: ["To be taken off in {month}", "بينخصم بشهر {month}"],
  PartnersOldAdd: ["Record an old settlement", "سجّل تسوية قديمة"],
  PartnersOldAddNote: [
    "Costs from before the opening, split into seven parts that come off profit, on paper only.",
    "مصاريف من قبل أول يوم، بتنقسم على سبع أجزاء وبتنخصم من الربح، على الورق بس.",
  ],
  PartnersOldFirst: ["The first month", "أول شهر"],
  PartnersOldNeedMonth: ["Choose the month.", "اختار الشهر."],
  PartnersOldMonthEarly: ["Choose {month} or a later month. The opening was in it.", "اختار {month} أو شهر بعده، لأنه أول يوم كان فيه."],
  PartnersOldReference: ["What proves it", "شو بيثبتها"],
  PartnersOldReferenceHint: ["An invoice or a file number, up to 200 letters.", "رقم فاتورة أو ملف، لحد 200 حرف."],
  PartnersOldNeedReference: ["Write what proves it, up to 200 letters.", "اكتب شو بيثبتها، لحد 200 حرف."],
  PartnersOldAttest: [
    "Were these costs used up before the opening, and neither paid in advance nor a partner's capital?",
    "هالمصاريف خلصت قبل أول يوم، ومش مدفوعة لقدّام ولا رأس مال شريك؟",
  ],
  PartnersOldAttestNo: ["Then it does not belong here, and nothing is recorded.", "إذاً مكانها مش هون، وما بينسجّل إشي."],
  PartnersOldEffect: [
    "{amount} is split into seven parts, one for each month from {month} to {last}. Somebody else has to approve it.",
    "{amount} بتنقسم على سبع أجزاء، جزء لكل شهر من {month} لـ {last}. ولازم يوافق عليها حدا ثاني.",
  ],
  PartnersOldSend: ["Send it for approval", "ابعته للموافقة"],
  PartnersOldSent: ["Sent for approval.", "انبعت للموافقة."],
  PartnersOldMoved: [
    "The first-day record changed while the window was open. Nothing was sent. Close it and start again.",
    "سجل أول يوم تغيّر والشباك مفتوح. ما انبعت إشي. سكّره وابدأ من جديد.",
  ],
  PartnersOldYourTurn: ["Your decision", "القرار إلك"],
  PartnersOldTheirTurn: ["Waiting for somebody else", "ناطرين حدا ثاني"],
  PartnersOldAnyTurn: ["Waiting for approval", "ناطرة موافقة"],
  PartnersOldWhoReading: ["Checking who recorded it", "عم نشوف مين سجّلها"],
  PartnersOldWhoUnread: [
    "We could not check who recorded it, so it cannot be approved now.",
    "ما قدرنا نعرف مين سجّلها، فما بتقدر توافق عليها هلأ.",
  ],
  PartnersOldDecide: ["An old settlement of [{amount}] is waiting.", "تسوية قديمة بقيمة [{amount}] ناطرة موافقة."],
  PartnersOldOwn: ["You recorded it, so somebody else approves it.", "إنت سجّلتها، فلازم يوافق عليها حدا ثاني."],
  PartnersOldProof: ["What proves it: {reference}", "شو بيثبتها: {reference}"],
  PartnersOldYes: ["Approve", "وافق"],
  PartnersOldNo: ["Refuse", "ارفض"],
  PartnersOldYesTitle: ["Approve the old settlement?", "توافق على التسوية القديمة؟"],
  PartnersOldNoTitle: ["Refuse the old settlement?", "ترفض التسوية القديمة؟"],
  PartnersOldNoNote: ["Nothing is taken off, and another one can be recorded.", "ما بينخصم إشي، وبنقدر نسجّل غيرها."],
  PartnersOldYesDone: ["The settlement is approved.", "توافق على التسوية."],
  PartnersOldNoDone: ["The settlement is refused.", "انرفضت التسوية."],
  PartnersOldDecided: [
    "This settlement is not waiting any more. Close the window and look again.",
    "التسوية ما عادت ناطرة موافقة. سكّر الشباك وشوف من جديد.",
  ],
  PartnersOldCannotCheck: [
    "We could not check the settlement now, so nothing was sent. Try again.",
    "ما قدرنا نتأكد من التسوية هلأ، فما انبعت إشي. جرّب كمان مرة.",
  ],
});
export const accountingPartnersEn = accountingPartnersMessages.en;
export const accountingPartnersAr = accountingPartnersMessages.ar;
