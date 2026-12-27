import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * Super-admin AI drafts control (/admin/ai and the per-dealership switch on the
 * admin organization page, SCRUM-980). Every key is prefixed `AiAdmin` so none
 * can collide with the rule-based Smart Reply keys.
 */
const aiAdminMessages = defineBilingualMessages({
  // Page
  AiAdminTitle: ["AI drafts", "مسودات الذكاء الاصطناعي"],
  AiAdminDescription: [
    "Control AI-written reply drafts for every dealership. A draft changes nothing until a person accepts it.",
    "تحكّم في مسودات الردود التي يكتبها الذكاء الاصطناعي لجميع المعارض. لا يكون للمسودة أي أثر قبل أن يعتمدها أحد الموظفين.",
  ],
  AiAdminLoading: ["Loading…", "جارٍ التحميل…"],
  AiAdminCancel: ["Cancel", "إلغاء"],

  // Platform switch
  AiAdminMasterTitle: ["Platform switch", "المفتاح العام للمنصة"],
  AiAdminMasterLabel: ["AI drafts on the platform", "مسودات الذكاء الاصطناعي على مستوى المنصة"],
  AiAdminMasterHint: [
    "Turns AI drafts on or off for every dealership at once.",
    "يشغّل مسودات الذكاء الاصطناعي أو يوقفها لجميع المعارض دفعة واحدة.",
  ],
  AiAdminMasterTurnedOn: ["AI drafts are now on for the platform.", "أصبحت مسودات الذكاء الاصطناعي مفعّلة على المنصة."],
  AiAdminMasterTurnedOff: ["AI drafts are now off for the platform.", "أصبحت مسودات الذكاء الاصطناعي متوقفة على المنصة."],
  AiAdminConditionsTitle: [
    "A dealership gets AI drafts only when all three are true:",
    "لا تعمل مسودات الذكاء الاصطناعي في أي معرض إلا إذا تحققت الشروط الثلاثة معاً:",
  ],
  AiAdminConditionPlatform: ["The platform switch is on.", "المفتاح العام للمنصة مفعّل."],
  AiAdminConditionDealership: [
    "The dealership's own switch is on, on its organization page.",
    "مفتاح المعرض نفسه مفعّل من صفحة المعرض.",
  ],
  AiAdminConditionKey: ["An Anthropic API key is saved on this page.", "مفتاح Anthropic API محفوظ في هذه الصفحة."],

  // Provider key
  AiAdminKeyTitle: ["Anthropic API key", "مفتاح Anthropic API"],
  AiAdminKeyDescription: [
    "The key is stored encrypted and is never shown again. Only its last four characters are displayed.",
    "يُحفظ المفتاح مشفّراً ولا يُعرض مرة أخرى أبداً، ولا يظهر منه إلا آخر أربعة أحرف.",
  ],
  AiAdminKeyStatusSet: ["Saved", "محفوظ"],
  AiAdminKeyStatusNotSet: ["Not set", "لم يُضف بعد"],
  AiAdminKeyEndsIn: ["Ends in", "ينتهي بـ"],
  AiAdminKeySavedOn: ["Saved on", "تاريخ الحفظ"],
  AiAdminKeyInputLabel: ["Key", "المفتاح"],
  AiAdminKeyReplaceLabel: ["Replace with a new key", "استبداله بمفتاح جديد"],
  AiAdminKeyInputPlaceholder: [
    "Paste the key from the Anthropic console",
    "الصق المفتاح من لوحة تحكم Anthropic",
  ],
  AiAdminKeySave: ["Save key", "حفظ المفتاح"],
  AiAdminKeySaving: ["Saving…", "جارٍ الحفظ…"],
  AiAdminKeySaved: ["The key was saved.", "تم حفظ المفتاح."],
  AiAdminKeyRemove: ["Remove key", "إزالة المفتاح"],
  AiAdminKeyRemoving: ["Removing…", "جارٍ الإزالة…"],
  AiAdminKeyRemoved: ["The key was removed.", "تمت إزالة المفتاح."],
  AiAdminKeyRemoveTitle: ["Remove the Anthropic key?", "هل تريد إزالة مفتاح Anthropic؟"],
  AiAdminKeyRemoveBody: [
    "AI drafts stop for every dealership until a new key is saved. The removed key cannot be recovered.",
    "ستتوقف مسودات الذكاء الاصطناعي في جميع المعارض حتى يُحفظ مفتاح جديد، ولا يمكن استرجاع المفتاح بعد إزالته.",
  ],
  AiAdminEncryptionMissingTitle: ["Keys cannot be saved yet", "لا يمكن حفظ المفاتيح حالياً"],
  AiAdminEncryptionMissingBody: [
    "Encryption is not configured on the server. Ask whoever manages the deployment to configure it, then reload this page.",
    "لم يُضبط التشفير على الخادم بعد. اطلب من المسؤول عن الخادم ضبطه، ثم أعد تحميل هذه الصفحة.",
  ],
  ServerError_AI_KEY_FORMAT_INVALID: ["The API key format is not valid.", "صيغة المفتاح غير صحيحة."],
  ServerError_AI_KEY_ENCRYPTION_NOT_CONFIGURED: [
    "AI key encryption is not configured on this deployment.",
    "تشفير مفاتيح الذكاء الاصطناعي غير مضبوط على هذا الخادم.",
  ],
  ServerError_AI_KEY_SAVE_FAILED: [
    "The API key could not be saved. Please try again later.",
    "تعذّر حفظ المفتاح. حاول مرة أخرى لاحقاً.",
  ],

  // Connection test (one sentence per result code of aiAdmin.testProviderConnection)
  AiAdminTestConnection: ["Test connection", "اختبار الاتصال"],
  AiAdminTestingConnection: ["Testing…", "جارٍ الاختبار…"],
  AiAdminConnectionOk: ["Connected. The saved key works.", "تم الاتصال، والمفتاح المحفوظ يعمل."],
  AiAdminConnection_AUTH_FAILED: [
    "Anthropic rejected the saved key. Check it, or save a new one.",
    "رفضت Anthropic المفتاح المحفوظ. تحقّق منه أو احفظ مفتاحاً جديداً.",
  ],
  AiAdminConnection_MODEL_UNAVAILABLE: [
    "The key works, but the AI model is not available to this Anthropic account.",
    "المفتاح يعمل، لكن نموذج الذكاء الاصطناعي غير متاح لحساب Anthropic هذا.",
  ],
  AiAdminConnection_PROVIDER_UNREACHABLE: [
    "Anthropic could not be reached. Try again in a few minutes.",
    "تعذّر الوصول إلى Anthropic. حاول مرة أخرى بعد بضع دقائق.",
  ],
  AiAdminConnection_KEY_NOT_SET: ["No key is saved yet.", "لم يُحفظ أي مفتاح بعد."],
  AiAdminConnection_ENCRYPTION_NOT_CONFIGURED: [
    "The saved key could not be opened. Encryption on the server is missing or has changed.",
    "تعذّر فتح المفتاح المحفوظ، فإعداد التشفير على الخادم غير موجود أو تغيّر.",
  ],
  AiAdminConnection_EGRESS_SUNK: [
    "Outgoing AI connections are switched off on this deployment, so nothing was sent to Anthropic.",
    "اتصالات الذكاء الاصطناعي الخارجية متوقفة على هذا الخادم، لذا لم يُرسَل شيء إلى Anthropic.",
  ],
  AiAdminConnectionTestFailed: [
    "The connection test could not run. Please try again later.",
    "تعذّر إجراء اختبار الاتصال. حاول مرة أخرى لاحقاً.",
  ],

  ServerError_AI_DRAFT_NOT_ENABLED: [
    "AI drafts are not turned on for this dealership.",
    "المسودات الذكية غير مفعّلة لهذا المعرض.",
  ],
  ServerError_AI_DRAFT_NO_CONVERSATION: [
    "This customer has no private message conversation to reply to.",
    "لا توجد محادثة خاصة مع هذا العميل للرد عليها.",
  ],
  ServerError_AI_DRAFT_NOT_FOUND: ["This draft was not found.", "لم يتم العثور على هذه المسودة."],
  ServerError_AI_DRAFT_RATE_LIMITED: [
    "Too many draft requests. Please wait a moment and try again.",
    "عدد كبير من طلبات المسودات. يرجى الانتظار قليلاً ثم المحاولة مجدداً.",
  ],

  ServerError_AI_ASSISTANT_NOT_ENABLED: [
    "The assistant is not turned on for this dealership.",
    "المساعد غير مفعّل لهذا المعرض.",
  ],
  ServerError_AI_ASSISTANT_RATE_LIMITED: [
    "Too many assistant requests. Please wait a moment and try again.",
    "عدد كبير من طلبات المساعد. يرجى الانتظار قليلاً ثم المحاولة مجدداً.",
  ],

  // Enabled dealerships
  AiAdminOrgsTitle: ["Dealerships with AI drafts on", "المعارض المفعّلة لها مسودات الذكاء الاصطناعي"],
  AiAdminOrgsEmpty: ["No dealership has AI drafts on.", "لا يوجد معرض مفعّلة له مسودات الذكاء الاصطناعي."],
  AiAdminOrgsEmptyHint: [
    "Turn it on from a dealership's organization page.",
    "يمكن تفعيلها من صفحة المعرض.",
  ],
  AiAdminOrgsCapped: ["Showing the first {count}.", "يُعرض أول {count} معرض فقط."],

  // Per-dealership switch (admin organization page)
  AiAdminOrgSwitchLabel: ["AI drafts for this dealership", "مسودات الذكاء الاصطناعي لهذا المعرض"],
  AiAdminOrgSwitchHint: [
    "Works only while the platform switch is on and an Anthropic key is saved.",
    "لا تعمل إلا عند تفعيل المفتاح العام للمنصة ووجود مفتاح Anthropic محفوظ.",
  ],
  AiAdminOrgSwitchManage: ["Platform AI settings", "إعدادات الذكاء الاصطناعي للمنصة"],
  AiAdminOrgSwitchTurnedOn: ["AI drafts are now on for this dealership.", "أصبحت مسودات الذكاء الاصطناعي مفعّلة لهذا المعرض."],
  AiAdminOrgSwitchTurnedOff: ["AI drafts are now off for this dealership.", "أصبحت مسودات الذكاء الاصطناعي متوقفة لهذا المعرض."],

  // Lead agent shadow mode: the dealership switch (SCRUM-1181)
  AiAdminShadowSwitchLabel: ["Lead agent shadow mode", "التجربة الصامتة لمساعد الرد على العملاء"],
  AiAdminShadowSwitchHint: [
    "Records what the lead agent would have replied. Nothing is sent to customers. Works only while the platform switch is on and an Anthropic key is saved.",
    "تسجّل الردود التي كان المساعد سيرسلها، ولا يُرسَل أي شيء إلى العملاء. لا تعمل إلا عند تفعيل المفتاح العام للمنصة ووجود مفتاح Anthropic محفوظ.",
  ],
  AiAdminShadowSwitchReview: ["Rate the replies", "تقييم الردود"],
  AiAdminShadowSwitchTurnedOn: ["Shadow mode is now on for this dealership.", "أصبحت التجربة الصامتة مفعّلة لهذا المعرض."],
  AiAdminShadowSwitchTurnedOff: ["Shadow mode is now off for this dealership.", "أصبحت التجربة الصامتة متوقفة لهذا المعرض."],

  // Lead agent shadow replies: the rating page
  AiAdminShadowTitle: ["Lead agent replies", "ردود المساعد على العملاء"],
  AiAdminShadowDescription: [
    "What the lead agent would have replied. None of these replies was sent.",
    "الردود التي كان المساعد سيرسلها. لم يُرسَل أي رد منها.",
  ],
  AiAdminShadowBack: ["Back to the dealership", "العودة إلى صفحة المعرض"],
  AiAdminShadowMessageNote: [
    "Start a 30-minute review session to show customer messages above their replies.",
    "ابدأ جلسة مراجعة لمدة ٣٠ دقيقة لعرض رسائل العملاء فوق الردود.",
  ],
  AiAdminShadowOriginal: ["Customer message", "رسالة العميل"],
  AiAdminShadowOriginalWithContext: [
    "Stored message (may include ad or conversation context)",
    "النص المحفوظ للرسالة (قد يتضمّن تفاصيل إعلان أو سياق المحادثة)",
  ],
  AiAdminShadowOriginalMissing: ["Original text unavailable.", "نص الرسالة الأصلية غير متاح."],
  AiAdminShadowOriginalRestricted: ["Message access is unavailable for this session.", "عرض الرسالة غير متاح في هذه الجلسة."],
  AiAdminShadowAccessStart: ["Show customer messages", "عرض رسائل العملاء"],
  AiAdminShadowAccessEnd: ["End review session", "إنهاء جلسة المراجعة"],
  AiAdminShadowAccessActive: ["A time-limited review session is active.", "جلسة المراجعة المؤقتة مفعّلة."],
  AiAdminShadowAccessScope: [
    "This starts an audited session with the selected member's permissions and replaces any previous session.",
    "تُسجَّل الجلسة بصلاحيات الموظف المحدد، وتستبدل أي جلسة دخول سابقة باسم موظف.",
  ],
  AiAdminShadowAccessMember: ["Dealership member", "موظف المعرض"],
  AiAdminShadowAccessReason: ["Reason for access", "سبب الاطلاع"],
  AiAdminShadowAccessChoose: ["Choose a member", "اختر موظفًا"],
  AiAdminShadowAccessFailed: ["Could not change message access. Try again.", "تعذّر تغيير صلاحية عرض الرسائل. حاول مرة أخرى."],
  AiAdminShadowAccessLoadFailed: ["Could not load review access.", "تعذّر تحميل صلاحية المراجعة."],
  AiAdminShadowCorrection: ["Suggested reply", "الرد المقترح"],
  AiAdminShadowCorrectionHint: ["Saved with the rating for review and future assistant improvements.", "يُحفظ مع التقييم للمراجعة وتحسين المساعد لاحقًا."],
  AiAdminShadowCorrectionAccess: [
    "Start a review session on this page to edit the suggested reply.",
    "ابدأ جلسة مراجعة من نفس الصفحة لتعديل الرد المقترح.",
  ],
  AiAdminShadowRateOnly: ["Save rating only", "حفظ التقييم فقط"],
  AiAdminPlaygroundTitle: ["Test the assistant", "اختبار المساعد"],
  AiAdminPlaygroundHint: ["Chat as a customer. Replies appear here only.", "جرّب المحادثة كأنك عميل. الردود بتظهر هون فقط."],
  AiAdminPlaygroundVehicle: ["Vehicle in the conversation", "السيارة موضوع المحادثة"],
  AiAdminPlaygroundNoVehicle: ["No vehicle selected", "بدون تحديد سيارة"],
  AiAdminPlaygroundReset: ["New conversation", "محادثة جديدة"],
  AiAdminPlaygroundCompose: ["Write as the customer", "اكتب رسالة كأنك عميل"],
  AiAdminPlaygroundSend: ["Send test message", "إرسال رسالة تجريبية"],
  AiAdminPlaygroundLimit: ["The dealership reached today's test limit.", "وصل المعرض للحد اليومي للاختبار."],
  AiAdminPlaygroundFailed: ["The assistant could not run this test. Check access or try again.", "تعذّر تشغيل الاختبار. تحقّق من صلاحيتك أو حاول مرة أخرى."],
  AiAdminShadowFilterLabel: ["Show replies", "عرض الردود"],
  AiAdminShadowFilterUnrated: ["To rate", "بانتظار التقييم"],
  AiAdminShadowVerdict_correct: ["Correct", "صحيح"],
  AiAdminShadowVerdict_wrong_fact: ["Wrong fact", "معلومة خاطئة"],
  AiAdminShadowVerdict_wrong_reply: ["Wrong reply", "رد غير مناسب"],
  AiAdminShadowMeaning_correct: ["The reply could have been sent.", "كان يمكن إرسال الرد كما هو."],
  AiAdminShadowMeaning_wrong_fact: [
    "It states a wrong availability, specification or other fact.",
    "يذكر الرد معلومة خاطئة عن توفّر السيارة أو مواصفاتها أو غير ذلك.",
  ],
  AiAdminShadowMeaning_wrong_reply: [
    "The facts are right, but it does not answer the message.",
    "المعلومات صحيحة، لكن الرد لا يجيب عن رسالة العميل.",
  ],
  AiAdminShadowLoadFailed: ["The replies could not be loaded.", "تعذّر تحميل الردود."],

  // One reply
  AiAdminShadowNoName: ["Name not available", "الاسم غير متاح"],
  AiAdminShadowPlatform_instagram: ["Instagram", "إنستغرام"],
  AiAdminShadowPlatform_facebook: ["Facebook", "فيسبوك"],
  AiAdminShadowReplyLabel: ["The reply it would have sent", "الرد الذي كان سيُرسَل"],
  AiAdminShadowNoReplyText: ["It would have sent nothing.", "لم يكن المساعد سيرسل أي رد."],
  AiAdminShadowUnderstood: ["What it understood", "ما فهمه المساعد"],
  AiAdminShadowIntent_greeting: ["Greeting", "تحية"],
  AiAdminShadowIntent_availability: ["Is the car available", "توفّر السيارة"],
  AiAdminShadowIntent_specs: ["Specifications", "المواصفات"],
  AiAdminShadowIntent_location: ["Showroom location", "موقع المعرض"],
  AiAdminShadowIntent_book_visit: ["Book a visit", "حجز زيارة"],
  AiAdminShadowIntent_price: ["Price", "السعر"],
  AiAdminShadowIntent_financing: ["Financing", "التمويل"],
  AiAdminShadowIntent_discount: ["Discount", "الخصم"],
  AiAdminShadowIntent_trade_in: ["Trade-in", "استبدال سيارة"],
  AiAdminShadowIntent_complaint: ["Complaint", "شكوى"],
  AiAdminShadowIntent_wants_person: ["Wants to talk to a person", "يريد التحدث مع موظف"],
  AiAdminShadowIntent_other: ["Something else", "أمر آخر"],
  AiAdminShadowHandover: ["Would hand over to a person", "كان سيحوّل المحادثة إلى موظف"],
  AiAdminShadowVisit: ["Visit requested for", "طلب زيارة بتاريخ"],
  AiAdminShadowFacts: ["Car facts it used", "بيانات السيارة التي اعتمد عليها"],
  AiAdminShadowFactsMissing: [
    "The car's facts were not recorded with this reply.",
    "لم تُسجَّل بيانات السيارة مع هذا الرد.",
  ],
  AiAdminShadowTransmission_automatic: ["Automatic", "أوتوماتيك"],
  AiAdminShadowTransmission_manual: ["Manual", "يدوي"],
  AiAdminShadowInspection: ["Inspection", "الفحص"],
  AiAdminShadowInspectionPassed: ["Passed", "ناجح"],
  AiAdminShadowInspectionNotPassed: ["No verified pass", "لا يوجد فحص ناجح موثّق"],
  AiAdminShadowRateLabel: ["Rate this reply", "تقييم هذا الرد"],
  AiAdminShadowRatedOn: ["Rated on {date}", "تاريخ التقييم: {date}"],
  AiAdminShadowRated: ["Rating saved.", "تم حفظ التقييم."],
  AiAdminShadowRateFailed: ["The rating was not saved. Try again.", "لم يُحفظ التقييم. حاول مرة أخرى."],

  // Why no reply was produced (one per failure reason)
  AiAdminShadowFailed: ["No reply was produced", "لم يُنتَج أي رد"],
  AiAdminShadowFailure_timeout: ["The AI provider did not answer in time.", "لم يستجب مزوّد الذكاء الاصطناعي في الوقت المحدد."],
  AiAdminShadowFailure_provider_error: ["The AI provider returned an error.", "حدث خطأ لدى مزوّد الذكاء الاصطناعي."],
  AiAdminShadowFailure_provider_auth: ["The AI provider rejected the saved key.", "رفض مزوّد الذكاء الاصطناعي المفتاح المحفوظ."],
  AiAdminShadowFailure_provider_rate_limited: [
    "The AI provider refused because of too many requests.",
    "رفض مزوّد الذكاء الاصطناعي الطلب بسبب كثرة الطلبات.",
  ],
  AiAdminShadowFailure_refusal: ["The AI model declined to answer.", "امتنع نموذج الذكاء الاصطناعي عن الإجابة."],
  AiAdminShadowFailure_truncated: ["The AI answer was cut off.", "انقطعت إجابة الذكاء الاصطناعي قبل اكتمالها."],
  AiAdminShadowFailure_invalid_output: ["The AI answer could not be read.", "تعذّرت قراءة إجابة الذكاء الاصطناعي."],
  AiAdminShadowFailure_key_unavailable: ["The saved key could not be opened.", "تعذّر فتح المفتاح المحفوظ."],
  AiAdminShadowFailure_egress_sunk: [
    "Outgoing AI connections are switched off on this deployment.",
    "اتصالات الذكاء الاصطناعي الخارجية متوقفة على هذا الخادم.",
  ],
  AiAdminShadowFailure_not_enabled: ["AI was not turned on.", "لم يكن الذكاء الاصطناعي مفعّلاً."],
  AiAdminShadowFailureUnknown: ["The reason was not recorded.", "لم يُسجَّل السبب."],

  // Empty lists
  AiAdminShadowNoneYet: ["No replies yet.", "لا توجد ردود بعد."],
  AiAdminShadowNoneYetHint: [
    "Replies appear here once shadow mode is on and a customer writes on Instagram or Facebook.",
    "تظهر الردود هنا بعد تفعيل التجربة الصامتة ووصول رسالة من عميل على إنستغرام أو فيسبوك.",
  ],
  AiAdminShadowNoneWaiting: ["No reply is waiting for a rating.", "لا يوجد رد بانتظار التقييم."],
  AiAdminShadowNoneWaitingHint: [
    'Rated replies and failed attempts are under "All".',
    "الردود التي قُيّمت والمحاولات التي لم تنجح موجودة ضمن «الكل».",
  ],
  AiAdminShadowNone_correct: ["No reply is rated correct.", "لا يوجد رد تقييمه «صحيح»."],
  AiAdminShadowNone_wrong_fact: ["No reply is rated wrong fact.", "لا يوجد رد تقييمه «معلومة خاطئة»."],
  AiAdminShadowNone_wrong_reply: ["No reply is rated wrong reply.", "لا يوجد رد تقييمه «رد غير مناسب»."],
  AiAdminShadowNoneProvesNothing: [
    'This proves nothing while replies still wait under "To rate".',
    "هذا لا يثبت شيئاً ما دامت هناك ردود بانتظار التقييم.",
  ],
  AiAdminShadowNoneLoaded: ["Nothing left here. Load more to continue.", "لم يبقَ شيء هنا. حمّل المزيد للمتابعة."],
});

export const aiAdminEn = aiAdminMessages.en;
export const aiAdminAr = aiAdminMessages.ar;
