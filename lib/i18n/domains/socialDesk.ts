import { defineBilingualMessages } from "../defineBilingualMessages";

/** Words of the social inbox page: messages and comments from Instagram and Facebook. */
const socialDeskMessages = defineBilingualMessages({
  // What is needed now.
  SocWaiting_one: ["1 conversation is waiting for a reply", "محادثة وحدة ناطرة رد"],
  SocWaiting_two: ["{n} conversations are waiting for a reply", "محادثتين ناطرين رد"],
  SocWaiting_few: ["{n} conversations are waiting for a reply", "{n} محادثات ناطرين رد"],
  SocWaiting_other: ["{n} conversations are waiting for a reply", "{n} محادثة ناطرة رد"],
  SocWaitingMin_one: ["At least 1 conversation is waiting for a reply", "في محادثة ناطرة رد، ويمكن أكثر"],
  SocWaitingMin_two: ["At least {n} conversations are waiting for a reply", "في محادثتين ناطرين رد، ويمكن أكثر"],
  SocWaitingMin_few: ["At least {n} conversations are waiting for a reply", "في {n} محادثات ناطرين رد، ويمكن أكثر"],
  SocWaitingMin_other: ["At least {n} conversations are waiting for a reply", "في {n} محادثة ناطرة رد، ويمكن أكثر"],
  SocAllAnswered: ["Every conversation has been answered.", "كل المحادثات انردّ عليها."],

  // The list.
  SocList: ["Conversations", "المحادثات"],
  SocSearch: ["Search a name or word", "ابحث باسم أو كلمة"],
  SocShow: ["Show", "شو نعرض"],
  SocShow_all: ["All", "الكل"],
  SocShow_waiting: ["Waiting", "ناطرين رد"],
  SocShow_done: ["Answered", "انردّ عليهم"],
  SocNarrow: ["Narrow down", "حدّد أكثر"],
  SocPlatform: ["Platform", "المنصة"],
  SocAnyPlatform: ["Instagram and Facebook", "إنستغرام وفيسبوك"],
  SocKind: ["Type", "النوع"],
  SocAnyKind: ["Messages and comments", "رسائل وتعليقات"],
  SocOnlyMessages: ["Private messages", "رسائل خاصة"],
  SocOnlyComments: ["Public comments", "تعليقات عامة"],
  SocCar: ["Car", "السيارة"],
  SocAnyCar: ["With or without a car", "مع سيارة أو بدون"],
  SocWithCar: ["We know the car", "بنعرف السيارة"],
  SocWithoutCar: ["No car chosen", "بدون سيارة"],
  SocOrder: ["Order", "الترتيب"],
  // The server gives the last activity only, not since when somebody waits.
  SocOldestFirst: ["Last activity: oldest first", "آخر حركة: الأقدم أول"],
  SocNewestFirst: ["Last activity: newest first", "آخر حركة: الأجدد أول"],
  SocClearFilters: ["Clear all filters", "امسح كل الفلاتر"],
  SocLoadedOnly: [
    "This covers the newest conversations loaded so far. Load more to see older ones.",
    "هاي أجدد المحادثات اللي حمّلناها. حمّل كمان لتشوف الأقدم.",
  ],
  SocNoneInLoaded: ["Nothing matches in what is loaded so far.", "ما في شي مطابق باللي حمّلناه لهلأ."],
  SocNoneWaiting: ["No conversation is waiting for a reply.", "ما في محادثة ناطرة رد."],
  SocNoneMatch: ["No conversation matches this.", "ما في محادثة مطابقة."],
  SocLoadMore: ["Load more conversations", "حمّل محادثات كمان"],
  SocTagWaiting: ["Waiting", "ناطر رد"],
  SocTagNotSent: ["Reply not sent", "ردك ما انبعت"],
  SocTagUnknown: ["We do not know if your reply was sent", "ما بنعرف إذا انبعت ردك"],
  SocTagSending: ["Sending", "عم ينبعت"],
  SocTagUnsent: ["Unsent text", "كتبت وما بعتت"],
  SocMessageCount_one: ["1 message", "رسالة وحدة"],
  SocMessageCount_two: ["{n} messages", "رسالتين"],
  SocMessageCount_few: ["{n} messages", "{n} رسائل"],
  SocMessageCount_other: ["{n} messages", "{n} رسالة"],
  SocNoText: ["No text", "بدون نص"],
  SocMoreCars: ["{car} and {n} more", "{car} و{n} غيرها"],
  SocListFailed: ["We could not load the conversations.", "ما قدرنا نحمّل المحادثات."],

  // Nothing yet, and accounts.
  SocEmptyTitle: ["No messages yet", "ما وصلت رسائل لسا"],
  // Linked is all the server knows: not that an account works or that messages arrive.
  SocEmptyLinked: ["Instagram and Facebook are linked to the dealership.", "إنستغرام وفيسبوك مربوطين بالمعرض."],
  SocEmptyConnect: [
    "Instagram and Facebook are not both linked to the dealership.",
    "في حساب على إنستغرام أو فيسبوك مش مربوط بالمعرض.",
  ],
  SocConnect: ["Connect the accounts", "اربط الحسابات"],
  SocOffTitle: ["{platform} is not connected", "{platform} مش مربوط"],
  SocOffNote: [
    "New {platform} messages and comments do not arrive here, and replies cannot be sent.",
    "رسائل وتعليقات {platform} الجديدة ما بتوصل هون، والرد ما بينبعت.",
  ],
  SocConnectAgain: ["Connect it again", "ارجع اربطه"],
  SocAccountsUnchecked: [
    "We could not check whether the accounts are connected.",
    "ما قدرنا نتأكد إذا الحسابات مربوطة.",
  ],

  // One conversation.
  SocBack: ["All messages", "كل الرسائل"],
  SocPick: ["Choose a conversation to read and reply.", "اختار محادثة لتقراها وترد."],
  SocAnswerNext: ["Answer the next one", "رد على اللي بعدها"],
  SocThreadFailed: ["We could not load this conversation.", "ما قدرنا نحمّل هالمحادثة."],
  SocThreadGone: ["This conversation is not here.", "هالمحادثة مش موجودة هون."],
  SocWhere_instagram_dm: ["Instagram, private message", "إنستغرام، رسالة خاصة"],
  SocWhere_facebook_dm: ["Facebook, private message", "فيسبوك، رسالة خاصة"],
  SocWhere_instagram_comment: ["Instagram, public comment", "إنستغرام، تعليق عام"],
  SocWhere_facebook_comment: ["Facebook, public comment", "فيسبوك، تعليق عام"],
  SocOpenLead: ["Open the lead", "افتح صفحة المهتم"],
  SocAddLead: ["Add to leads", "ضيف عالمهتمين"],
  SocOpenOn_instagram: ["Open on Instagram", "افتحها على إنستغرام"],
  SocOpenOn_facebook: ["Open on Facebook", "افتحها على فيسبوك"],
  SocAbout: ["About", "الحكي عن"],
  SocNoCar: ["We do not know which car", "ما بنعرف أي سيارة"],
  SocChooseCar: ["Choose the car", "اختار السيارة"],
  SocChooseCarRest: ["Choose it for the other messages", "اختارها لباقي الرسائل"],
  SocMessages: ["Messages", "الرسائل"],
  SocAutoReply: ["Automatic reply", "رد تلقائي"],
  SocYourSide: ["From the dealership", "من المعرض"],
  SocHistoryLoading: ["Looking for older messages…", "عم ندوّر على رسائل أقدم…"],
  SocHistoryFailed: [
    "The older messages did not come from Facebook.",
    "ما قدرنا نجيب الرسائل الأقدم من فيسبوك.",
  ],
  SocHistoryFetch: ["Bring older messages from Facebook", "هات الرسائل الأقدم من فيسبوك"],
  // The server may come back without having asked Facebook, and does not say so.
  SocHistoryEnded: ["If Facebook gives us older messages, they will show here.", "إذا فيسبوك عطانا رسائل أقدم، بتظهر هون."],

  // The reply box.
  SocWriteReply: ["Write your reply", "اكتب ردك"],
  SocWritePublic: ["Write a public reply", "اكتب رد عام"],
  SocSend: ["Send", "ابعت"],
  SocSendPublic: ["Post", "انشر"],
  SocSending: ["Sending…", "عم نبعت…"],
  SocPrivate: ["Private: only {name} sees this reply.", "خاص: ما حدا بيشوف هالرد غير {name}."],
  SocPublic: ["Careful: everyone can see this reply.", "انتبه: الكل بيشوف هالرد."],
  SocFrom: ["It goes out on {platform}.", "بينبعت على {platform}."],
  SocFromAccount: ["It goes out on {platform} from {account}.", "بينبعت على {platform} من حساب {account}."],
  SocAnswering: ["Your reply to {name}:", "ردك على {name}:"],
  SocAnswerThis: ["Answer this comment", "رد على هالتعليق"],
  SocAlreadyAnswered: ["The dealership already answered this comment:", "المعرض ردّ على هالتعليق:"],
  SocAnother: ["Send another public reply", "ابعت رد عام ثاني"],
  SocCommentsAnswered: ["Every comment here has been answered.", "كل التعليقات هون انردّ عليها."],
  SocAnotherReply: ["To add another reply, open it on {platform}.", "إذا بدك تضيف رد ثاني، افتحها على {platform}."],
  SocProfile: ["@{handle} on Instagram", "@{handle} على إنستغرام"],
  SocSent: ["Reply sent.", "انبعت الرد."],
  SocPosted: ["Your reply was posted under the comment.", "نزل ردك تحت التعليق."],
  SocSuggest: ["Suggest a reply", "اقترحلي رد"],
  SocSuggestAgain: ["Suggest another", "اقترح غيره"],
  SocSuggestNote: ["Nothing is sent until you press send.", "ما بينبعت شي لحد ما تضغط ابعت."],
  SocSuggestOff: ["Suggestions are not available right now.", "الاقتراحات مش متوفرة هلأ."],
  SocSuggestWriting: ["Writing a suggestion…", "عم نكتب اقتراح…"],
  SocSuggestReady: ["The suggestion is in the box. Check it, then send.", "الاقتراح صار بالخانة. راجعه وابعته."],
  SocSuggestPerson: [
    "No suggestion for this one. It needs an answer from you.",
    "ما في اقتراح لهالرسالة. بدها رد منك.",
  ],
  SocSuggestFailed: ["The suggestion did not work. You can write the reply.", "ما زبط الاقتراح. فيك تكتب الرد بنفسك."],
  SocSuggestHeld: [
    "Your text was kept. Clear the box and press Suggest a reply to use the suggestion.",
    "تركنا كلامك مثل ما هو. فضّي الخانة واضغط «اقترحلي رد» لتستخدم الاقتراح.",
  ],
  SocSuggestClear: ["Clear the box to get a suggestion.", "فضّي الخانة ليطلعلك اقتراح."],

  // Why it was not sent, and why the box is closed.
  SocClosedTitle: ["You cannot reply from here", "ما بنقدر نرد من هون"],
  SocClosedReadOnly: [
    "You can read the messages, but replying needs permission to edit leads. A manager can give it to you.",
    "فيك تقرا الرسائل، بس الرد بدو صلاحية تعديل المهتمين. المدير بيقدر يعطيك إياها.",
  ],
  SocClosedOff: [
    "{platform} is not connected to the dealership, so replies cannot be sent.",
    "{platform} مش مربوط بالمعرض، فالرد ما بينبعت.",
  ],
  // Learned from a refused reply. The account may have been connected again since, and the server does not say.
  SocTrouble_signin: [
    "{platform} refused a reply because the sign-in had expired. Unless somebody connected the account again since then, replies will not go out.",
    "{platform} رفض رد لأنه تسجيل الدخول كان منتهي. إذا ما حدا رجع ربط الحساب من وقتها، الردود ما رح تنبعت.",
  ],
  SocTrouble_off: [
    "A reply was not sent because {platform} was not connected to the dealership. Unless somebody connected it since then, replies will not go out.",
    "في رد ما انبعت لأنه {platform} ما كان مربوط بالمعرض. إذا ما حدا ربطه من وقتها، الردود ما رح تنبعت.",
  ],
  SocTroubleClose: ["Close the warning", "سكّر التنبيه"],
  SocClosedWindow: [
    "{platform} no longer accepts a reply to this message, because too much time has passed. If {name} writes again you can reply.",
    "{platform} ما عاد يقبل رد على هالرسالة لأنه مر عليها وقت طويل. إذا وصلت رسالة جديدة من {name} بينفتح الرد.",
  ],
  SocAskManager: ["Ask a manager to connect it in settings.", "احكي مع المدير ليربطه من الإعدادات."],
  SocKeptText: ["Your text, not sent", "كلامك اللي ما انبعت"],
  SocOpenBox: ["Try to reply again", "جرّب ترد كمان مرة"],
  SocNotSent: ["The reply was not sent. Your text is still here.", "ما انبعت الرد. كلامك لسا هون."],
  SocRefused: ["{platform} refused it. Try again in a while.", "{platform} رفضه. جرّب بعد شوي."],
  SocGone: ["The message it answers is not here any more.", "الرسالة اللي بترد عليها ما عادت موجودة."],
  SocUnknown: [
    "We do not know if the reply was sent. Check the conversation on {platform} before you try again. Your text is still here.",
    "ما بنعرف إذا انبعت الرد. شوف المحادثة على {platform} قبل ما تجرّب كمان مرة. كلامك لسا هون.",
  ],
  SocDidNotArrive: ["I checked. It did not arrive", "تأكدت، ما وصل"],
  SocUnknownTo: [
    "We do not know if your reply to {name} was sent. Check the conversation on {platform} before you try again. The text was kept.",
    "ما بنعرف إذا انبعت ردك على {name}. شوف المحادثة على {platform} قبل ما تجرّب كمان مرة. كلامك محفوظ.",
  ],
  SocNotSentTo: ["Your reply to {name} was not sent. The text was kept.", "ردك على {name} ما انبعت. كلامك محفوظ."],

  // Choosing the car.
  SocCarTitle: ["Which car is this about?", "عن أي سيارة الحكي؟"],
  SocCarNote: [
    "It is saved on the messages of this conversation that have no car. Messages that already have one stay as they are.",
    "بتنحفظ على رسائل هالمحادثة اللي ما إلها سيارة. اللي إلها سيارة بتضل مثل ما هي.",
  ],
  SocCarField: ["The car", "السيارة"],
  SocCarPick: ["Choose a car", "اختار سيارة"],
  SocCarNeeded: ["Choose a car first.", "اختار سيارة أول."],
  SocCarFromMessage: ["Suggested from the message", "اقتراح من الرسالة"],
  SocCarFromPost: ["Suggested from the post", "اقتراح من المنشور"],
  SocCarSave: ["Save the car", "احفظ السيارة"],
  SocCarSaved: ["The conversation with {name} is linked to this car.", "محادثة {name} مربوطة بهالسيارة."],
  SocCarUnchecked: [
    "We could not confirm that the car was saved for {name}. Look at the conversation to see which car it shows.",
    "ما قدرنا نتأكد إذا انحفظت السيارة على محادثة {name}. شوف المحادثة أي سيارة ظاهرة فيها.",
  ],
  SocCarMoved: [
    "All these messages already have a car now, so nothing was changed.",
    "كل الرسائل صار إلها سيارة، فما غيّرنا شي.",
  ],
  SocCarsNone: ["There are no cars to choose from.", "ما في سيارات تختار منها."],
  SocCarsFailed: ["We could not load the cars.", "ما قدرنا نحمّل السيارات."],

  // The numbers.
  SocNumbers: ["How many people wrote", "كم واحد كتبلنا"],
  SocNumbersNote: ["People, messages and comments on each platform", "ناس ورسائل وتعليقات على كل منصة"],
  SocNumbersPeople: ["People", "ناس"],
  SocNumbersMessages: ["Private messages", "رسائل خاصة"],
  SocNumbersComments: ["Comments", "تعليقات"],
  SocNumbersFailed: ["We could not load the numbers.", "ما قدرنا نحمّل الأرقام."],
});

export const socialDeskEn = socialDeskMessages.en;
export const socialDeskAr = socialDeskMessages.ar;
