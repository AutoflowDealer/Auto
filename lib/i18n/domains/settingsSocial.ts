import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The "Instagram and Facebook" settings page (SCRUM-1207). A sentence about what a switch does has to
 * be true in the code that reads it: the two engagement handlers, `socialAutoPost` and `leadAssignment`.
 * The words the customer gets when no text was written are in socialSmartReply.ts.
 */
const settingsSocialMessages = defineBilingualMessages({
  SetSocNote: ["A switch works at once. A text is saved with its button.", "الزر بشتغل فوراً، والنص بتحفظه بزر الحفظ."],
  SetSocFailed: ["The accounts could not be checked.", "ما قدرنا نفحص الحسابات."],
  SetSocLoading: ["Checking your accounts", "عم نفحص حساباتك"],
  SetSocSaved: ["Saved.", "انحفظ."],

  // Not in the plan
  SetSocPlanTurn: ["Not in your plan", "مش ضمن باقتك"],
  SetSocPlanHead: ["Instagram and Facebook need [another plan].", "إنستغرام وفيسبوك بدهم [باقة ثانية]."],
  SetSocPlanNow: [
    "You are on the {plan} plan now. With a plan that includes them, comments and messages arrive here and become leads.",
    "إنت هلأ على الباقة {plan}. مع باقة فيها هالميزة، التعليقات والرسائل بتوصلك هون وبتصير مهتمين.",
  ],
  SetSocPlanSee: ["See the plans", "شوف الباقات"],
  SetSocPlanStill: ["Still connected", "لسا موصول"],
  SetSocPlanStillNote: [
    "New leads are still recorded from these accounts, and the automatic replies that are on still go out. Disconnect an account to stop that.",
    "المهتمين الجداد لسا بيتسجّلوا من هالحسابات، والردود التلقائية المفتوحة لسا بتنبعت. إذا بدك توقّف هالشي، افصل الحساب.",
  ],
  SetSocPlanNamesFailed: ["We could not check whether an account is still connected.", "ما قدرنا نفحص إذا في حساب لسا موصول."],

  // Nothing connected
  SetSocNoneHead: ["Your accounts are not connected", "حساباتك مش موصولة"],
  SetSocNoneNote: [
    "Once connected, people who comment or send a message become leads here, and you can post a car from its page.",
    "لما توصّلها، اللي بعلّق أو ببعت رسالة بصير مهتم عندك، وبتقدر تنشر السيارة من صفحتها.",
  ],

  // Connecting
  SetSocConnect: ["Connect {platform}", "وصّل {platform}"],
  SetSocNotConnected: ["Not connected", "مش موصول"],
  SetSocConnected: ["Connected", "موصول"],
  SetSocConnectNote: [
    "Connect it so its comments and messages arrive here.",
    "وصّله عشان توصلك تعليقاته ورسائله هون.",
  ],
  SetSocConnectAsk_instagram: [
    "It has to be a business or creator account. You go to Instagram, sign in there and agree, then come back here. AutoFlow does not see your password.",
    "لازم يكون الحساب للأعمال أو لصانع محتوى. رح تنتقل لإنستغرام، بتدخل هناك وبتوافق، وبترجع لهون. أوتوفلو ما بشوف كلمة السر.",
  ],
  SetSocConnectAsk_facebook: [
    "You go to Facebook, sign in there and agree, then come back here to choose the page. AutoFlow does not see your password.",
    "رح تنتقل لفيسبوك، بتدخل هناك وبتوافق، وبترجع لهون تختار الصفحة. أوتوفلو ما بشوف كلمة السر.",
  ],
  SetSocConnectUnsaved: [
    "You wrote a text and did not save it. Going there loses it.",
    "كتبت نص وما حفظته. إذا انتقلت هلأ بروح.",
  ],
  SetSocConnectGo: ["Go to {platform}", "روح على {platform}"],
  SetSocBack_ok: ["{platform} is connected.", "{platform} صار موصول."],
  SetSocBack_failed: ["{platform} was not connected. Try again.", "ما زبط توصيل {platform}. جرّب مرة ثانية."],
  SetSocBack_taken: [
    "This Instagram account is connected to another dealership on AutoFlow. Disconnect it there first.",
    "حساب إنستغرام هاد موصول بمعرض ثاني على أوتوفلو. افصله من هناك بالأول.",
  ],

  // Which Facebook page
  SetSocPagesHead: ["One step is left: choose the page", "ضايل خطوة: اختار الصفحة"],
  SetSocPagesNote: ["Facebook agreed. Tell us which page is your showroom's.", "فيسبوك وافق. احكيلنا أي صفحة هي لمعرضك."],
  SetSocPagesOther: [
    "{name} stays connected until you choose another page.",
    "{name} بتضل موصولة لحد ما تختار صفحة ثانية.",
  ],
  SetSocPagesChoose: ["Choose the page", "اختار الصفحة"],
  SetSocPagesWhich: ["Which page?", "أي صفحة؟"],
  SetSocPagesNeed: ["Choose a page.", "اختار صفحة."],
  SetSocPagesOk: ["Connect this page", "وصّل هالصفحة"],
  SetSocPagesNow: ["{name} is connected.", "{name} صارت موصولة."],

  // Disconnecting
  SetSocOff: ["Disconnect", "افصله"],
  SetSocOffAsk: ["Disconnect {platform}?", "تفصل {platform}؟"],
  SetSocOffNote: [
    "New comments and messages stop arriving, and no reply goes out. What arrived before stays, and so do your texts. After connecting again, check the switches.",
    "التعليقات والرسائل الجديدة بتبطّل توصل، وما بنبعت أي رد. اللي وصل قبل بيضل، ونصوصك كمان. ولما ترجّع توصّله، تأكد من الأزرار.",
  ],
  SetSocOffPosts: [
    "Automatic posting is switched off too, on Facebook as well, and stays off until you switch it on again.",
    "والنشر التلقائي بتسكّر كمان، حتى على فيسبوك، وبيضل مسكّر لحد ما ترجع تفتحه.",
  ],
  SetSocOffAccess: [
    "To take back the permission itself, do it from the settings of your {platform} account.",
    "وإذا بدك تسحب الموافقة نفسها، اعملها من إعدادات حسابك على {platform}.",
  ],
  SetSocOffDone: ["{platform} is disconnected.", "فصلنا {platform}."],

  // Leads
  SetSocLeads: ["New leads", "المهتمين الجداد"],
  SetSocLeadComments: ["Anyone who comments becomes a lead", "اللي بعلّق بصير مهتم"],
  SetSocLeadCommentsNote: [
    "The team is told too. When it is off, the comment is still in Messages.",
    "وبنخبّر الفريق كمان. وإذا كان مسكّر، التعليق بيضل بصفحة الرسائل.",
  ],
  SetSocLeadDms: ["Anyone who sends a message becomes a lead", "اللي ببعت رسالة بصير مهتم"],
  SetSocLeadDmsNote: [
    "The team is told too. When it is off, the message is still in Messages.",
    "وبنخبّر الفريق كمان. وإذا كان مسكّر، الرسالة بتضل بصفحة الرسائل.",
  ],
  SetSocLeadNumber: ["Only if the message has a phone number", "بس إذا كتب رقمه بالرسالة"],
  SetSocLeadNumberNote: [
    "A message without a number stays in Messages. If a number comes later, it becomes a lead then.",
    "الرسالة بدون رقم بتضل بصفحة الرسائل. وإذا بعت رقمه بعدين، بصير مهتم وقتها.",
  ],

  // Smart replies
  SetSocSmart: ["Smart replies", "الردود الذكية"],
  SetSocSmartNote: [
    "They answer what the customer asked. A complaint gets no automatic reply and the managers are told, but only where the smart reply is on.",
    "بترد على اللي سأل عنه العميل. والشكوى ما إلها رد تلقائي وبنخبّر المدراء فيها، بس هاد وين ما الرد الذكي مفتوح.",
  ],
  SetSocSmartDms: ["Smart reply to messages", "رد ذكي على الرسائل"],
  SetSocSmartDmsNote_instagram: ["Answers a greeting, and where you are.", "برد على الترحيب وعلى سؤال وين المعرض."],
  SetSocSmartDmsNote_facebook: [
    "Answers a greeting, and where you are. About a car, only when the message comes from a post you published from AutoFlow.",
    "برد على الترحيب وعلى سؤال وين المعرض. وعن السيارة، بس إذا الرسالة جاي من منشور نشرته من أوتوفلو.",
  ],
  SetSocSmartComments: ["Smart reply to comments", "رد ذكي على التعليقات"],
  SetSocSmartCommentsNote_public: [
    "Answers a greeting, and where you are. About a car, only under posts you published from AutoFlow. Everyone sees the reply under the post.",
    "برد على الترحيب وعلى سؤال وين المعرض. وعن السيارة، بس تحت المنشورات اللي نشرتها من أوتوفلو. والكل بشوف الرد تحت المنشور.",
  ],
  SetSocSmartCommentsNote_dm: [
    "Answers a greeting, and where you are. About a car, only under posts you published from AutoFlow. The reply goes in a private message.",
    "برد على الترحيب وعلى سؤال وين المعرض. وعن السيارة، بس تحت المنشورات اللي نشرتها من أوتوفلو. والرد بنبعت برسالة خاصة.",
  ],

  // Ready replies
  SetSocReady: ["Ready replies", "الردود الجاهزة"],
  SetSocReadyNote: [
    "The same words whatever they ask, taking turns: at most once a day to each person in messages and once in comments, on each account. If smart replies are on too, the smart one goes first, and a ready one goes only if no smart one went out that day.",
    "نفس الكلام شو ما كان السؤال، بالدور: بالكثير مرة باليوم لكل شخص على الرسائل ومرة على التعليقات، بكل حساب. وإذا الردود الذكية مفتوحة كمان، الذكي أول، والجاهز بس إذا ما انبعت رد ذكي بهداك اليوم.",
  ],
  SetSocReadyDms: ["Ready reply to messages", "رد جاهز على الرسائل"],
  SetSocReadyComments: ["Ready reply to comments", "رد جاهز على التعليقات"],
  SetSocReadyCommentsNote: ["Everyone sees it under the post.", "الكل بشوفه تحت المنشور."],
  SetSocReadyNone: ["Write a ready reply first, further down this page.", "اكتب رد جاهز بالأول، تحت بهالصفحة."],
  SetSocWhatSaid: ["What do the replies say?", "شو بتحكي الردود؟"],

  // Automatic posts
  SetSocPosts: ["Posting cars", "نشر السيارات"],
  SetSocPostsAuto: ["Post a car when it becomes available", "انشر السيارة لما تصير متاحة"],
  SetSocPostsAutoNote: [
    "On every account connected here, when someone changes the car's status to available and it has a photo. A car that becomes available any other way is not posted. The post is in English, with the price.",
    "على كل حساب موصول هون، لما حدا يغيّر حالة السيارة لمتاحة ويكون إلها صورة. وإذا صارت متاحة بأي طريقة ثانية ما بتننشر لحالها. والمنشور بالإنجليزي ومعه السعر.",
  ],

  // Sharing leads
  SetSocShare: ["When a new lead arrives", "لما يجي مهتم جديد"],
  SetSocShareAuto: ["Share new leads among the salespeople", "وزّع المهتمين الجداد على البائعين"],
  SetSocShareAutoNote: [
    "In turn, among those who take new leads, whether the lead came from here, the website or WhatsApp. When it is off, the lead waits without a salesperson, unless your website form names one.",
    "بالدور، بين اللي بياخدوا مهتمين جداد، سواء إجا المهتم من هون أو من الموقع أو من واتساب. وإذا كان مسكّر، المهتم بستنى بدون بائع، إلا إذا نموذج موقعك محدّد بائع.",
  ],
  SetSocShareWho: ["Who takes new leads?", "مين بياخد مهتمين جداد؟"],
  SetSocShareFailed: ["We could not check how new leads are shared.", "ما قدرنا نفحص كيف بيتوزّعوا المهتمين."],

  // What the replies say
  SetSocSay: ["What the replies say", "شو بتحكي الردود"],
  SetSocSayNote: ["They go out in your showroom's name, so write the way you talk.", "بتنبعت باسم معرضك، فاكتبها مثل ما بتحكي."],
  SetSocSayLanguage: [
    "A customer who writes in Arabic gets the Arabic text, and one who writes in English gets the English one. Both accounts use these texts.",
    "اللي بكتب بالعربي بوصله النص العربي، واللي بكتب بالإنجليزي بوصله الإنجليزي. والحسابين بستعملوا نفس النصوص.",
  ],
  SetSocArabic: ["In Arabic", "بالعربي"],
  SetSocEnglish: ["In English", "بالإنجليزي"],
  SetSocOwn_none: ["The built-in texts", "النصوص الجاهزة من أوتوفلو"],
  SetSocOwn_one: ["{n} text of yours", "نص واحد كتبته إنت"],
  SetSocOwn_two: ["{n} texts of yours", "نصين كتبتهم إنت"],
  SetSocOwn_few: ["{n} texts of yours", "{n} نصوص كتبتها إنت"],
  SetSocOwn_other: ["{n} texts of yours", "{n} نص كتبته إنت"],
  SetSocUnsaved: ["Not saved yet", "لسا ما انحفظ"],
  SetSocSave: ["Save", "احفظ"],
  SetSocSaveNamed: ["Save: {name}", "احفظ: {name}"],
  SetSocNothingToSave: ["No changes yet.", "ما في تغيير."],
  SetSocReads: ["For example, the customer reads:", "مثلاً، العميل بقرأ:"],
  SetSocReadsBuiltIn: ["Left empty, so the built-in text goes out. For example:", "فاضي، فبنبعت النص الجاهز. مثلاً:"],
  SetSocReadsNoAddress: [
    "There is no address in the settings, so this goes out instead:",
    "ما في عنوان بالإعدادات، فبنبعت هاد بداله:",
  ],
  SetSocFills: ["The system fills these in: {words}", "النظام بعبّي هدول: {words}"],
  SetSocFillsNone: ["The system fills nothing in this text.", "النظام ما بعبّي إشي بهالنص."],
  SetSocNotFilled: [
    "The system does not fill in {words} here. The customer would read it as it is.",
    "النظام ما بعبّي {words} هون. العميل رح يقرأها مثل ما هي.",
  ],
  SetSocChanged: ["Somebody changed this while you were writing. Now it says:", "حدا غيّر هاد وإنت بتكتب. صار مكتوب:"],
  SetSocChangedEmpty: ["Nothing: the ready one is used.", "ولا إشي: بنستعمل الجاهز."],
  SetSocChangedBlock: ["Nothing was saved. Something changed while you were writing; look at the fields above.", "ما حفظنا إشي. في شي تغيّر وإنت بتكتب، شوف الخانات فوق."],
  SetSocKeepMine: ["Keep mine", "خلّي تبعي"],
  SetSocTakeTheirs: ["Take what it says now", "خد المكتوب هلأ"],

  // The questions
  SetSocRowCar: ["The car and its price", "السيارة وسعرها"],
  SetSocRowWelcome: ["Welcome and location", "الترحيب والمكان"],
  SetSocRowMoney: ["Instalments", "الأقساط"],
  SetSocRowWhere: ["Where replies to comments show", "وين ببيّن الرد على التعليق"],
  SetSocRowReady: ["Ready replies on {platform}", "الردود الجاهزة على {platform}"],
  SetSocAsk_priceAvailable: ["Asked the price", "سأل عن السعر"],
  SetSocAsk_availableYes: ["Asked if it is still here, and it is", "سأل إذا لسا موجودة، وهي موجودة"],
  SetSocAsk_availableSold: ["Asked if it is still here, and it is sold", "سأل إذا لسا موجودة، وهي مبيوعة"],
  SetSocAsk_availableUnclear: ["Asked about a car that is not for sale now", "سأل عن سيارة مش معروضة هلأ"],
  SetSocAsk_vehicleInfo: ["Asked about its details", "سأل عن مواصفاتها"],
  SetSocAsk_greeting: ["Said hello", "سلّم علينا"],
  SetSocAsk_location: ["Asked where you are", "سأل وين المعرض"],
  SetSocAsk_locationFallback: ["Asked where you are, and no address is in the settings", "سأل وين المعرض، وما في عنوان بالإعدادات"],
  SetSocAsk_financingCalculated: ["The reply with the figure", "الرد مع الرقم"],
  SetSocAsk_financingGeneric: ["The general reply", "الرد العام"],

  // Instalments
  SetSocMoneyMode: ["When they ask about instalments", "لما يسأل عن الأقساط"],
  SetSocMoney_generic: ["A general reply, no figures", "رد عام، بدون أرقام"],
  SetSocMoney_calculated: ["Work out the instalment", "احسبله القسط"],
  SetSocMoneyPercent: ["First payment, %", "الدفعة الأولى، %"],
  SetSocMoneyPercentBad: ["Write a number from 0 to less than 100.", "اكتب رقم من 0 لأقل من 100."],
  SetSocMoneyCompany: ["On which company's terms?", "على شروط أي شركة؟"],
  SetSocMoneyCompanyChoose: ["Choose a company", "اختار شركة"],
  SetSocMoneyCompanyNeed: ["Choose the company first.", "اختار الشركة بالأول."],
  SetSocMoneyCompanyOff: ["{name}, not used now", "{name}، مش مستعملة هلأ"],
  SetSocMoneyCompanyGone: ["A company that was deleted", "شركة محذوفة"],
  SetSocMoneyCompanyNone: ["There is no finance company in use. Add one first.", "ما في شركة تمويل مستعملة. ضيف وحدة بالأول."],
  SetSocMoneyCompanyLoading: ["Loading the finance companies…", "عم نجيب شركات التمويل…"],
  SetSocMoneyCompanyFailed: ["The finance companies could not be loaded, so a figure cannot be set now.", "ما قدرنا نجيب شركات التمويل، فما بنقدر نحدد القسط هلأ."],
  SetSocMoneyCompanies: ["Finance companies", "شركات التمويل"],
  SetSocMoneyNoFigure: [
    "With this company no figure can be worked out, so the general reply goes out. Check its terms.",
    "مع هالشركة ما بزبط نحسب قسط، فبنبعت الرد العام. راجع شروطها.",
  ],
  SetSocMoneyPublic: [
    "Replies to comments show under the post now, so everyone would see the figure.",
    "الردود على التعليقات بتبيّن هلأ تحت المنشور، يعني الكل رح يشوف القسط.",
  ],
  SetSocMoneyKept: [
    "You also changed the first payment or the company. That is not saved. It is here if you choose to work out the instalment.",
    "وغيّرت كمان الدفعة الأولى أو الشركة، وهالتغيير ما انحفظ. بتلاقيه إذا اخترت نحسبله القسط.",
  ],
  SetSocMoneyKeptDrop: ["Drop that change", "الغي هالتغيير"],
  SetSocMoneySum_generic: ["No figures", "بدون أرقام"],
  SetSocMoneySum_calculated: ["Worked out for the customer", "بنحسبله القسط"],

  // Where a reply to a comment shows
  SetSocWhereAsk: ["The smart reply to a comment", "الرد الذكي على التعليق"],
  SetSocWhere_dm: ["In a private message", "برسالة خاصة"],
  SetSocWhere_public: ["Under the post, for everyone", "تحت المنشور، للكل"],
  SetSocWhereNote: ["A ready reply to a comment always shows under the post.", "الرد الجاهز على التعليق دايماً ببيّن تحت المنشور."],
  SetSocWherePublic: [
    "Everyone would read the price under the post, and the instalment if you chose to work it out.",
    "الكل رح يقرأ السعر تحت المنشور، والقسط كمان إذا اخترت تحسبه.",
  ],

  // Ready texts
  SetSocReadyText: ["Reply {n}", "الرد {n}"],
  SetSocReadyAdd: ["Add a reply", "ضيف رد"],
  SetSocReadyRemove: ["Remove reply {n}", "شيل الرد {n}"],
  SetSocReadyMax: ["Five replies at most.", "خمس ردود بالكثير."],
  SetSocReadyKeepOne: [
    "Ready replies are on for {platform}. Leave one text, or switch them off first.",
    "الردود الجاهزة مفتوحة على {platform}. خلّي نص واحد، أو سكّرها بالأول.",
  ],
  SetSocReadyNumber: ["When a message has a phone number", "لما تيجي رسالة فيها رقم تلفون"],
  SetSocReadyNumberNote: [
    "It goes out only while the ready reply to messages is on. Left empty, this goes out:",
    "بنبعته بس لما يكون الرد الجاهز على الرسائل مفتوح. وإذا تركته فاضي بنبعت:",
  ],
  SetSocReadySum_none: ["None written", "ما في ولا رد"],
  SetSocReadySum_one: ["{n} reply", "رد واحد"],
  SetSocReadySum_two: ["{n} replies, taking turns", "ردّين، بالدور"],
  SetSocReadySum_other: ["{n} replies, taking turns", "{n} ردود، بالدور"],

  // What the system fills in
  SetSocWord_model: ["the car", "السيارة"],
  SetSocWord_year: ["its year", "سنتها"],
  SetSocWord_price: ["its price", "سعرها"],
  SetSocWord_currency: ["the currency", "العملة"],
  SetSocWord_monthlyAmount: ["the monthly instalment", "القسط الشهري"],
  SetSocWord_trimSuffix: ["its trim", "فئتها"],
  SetSocWord_mileage: ["its distance", "العداد"],
  SetSocWord_color: ["its colour", "لونها"],
  SetSocWord_fuelType: ["its fuel", "الوقود"],
  SetSocWord_transmission: ["its gearbox", "الجير"],
  SetSocWord_dealershipName: ["your showroom's name", "اسم معرضك"],
  SetSocWord_dealershipAddress: ["your address", "عنوانك"],
  SetSocWord_phoneSuffix: ["your phone", "تلفونك"],
});

export const settingsSocialEn = settingsSocialMessages.en;
export const settingsSocialAr = settingsSocialMessages.ar;
