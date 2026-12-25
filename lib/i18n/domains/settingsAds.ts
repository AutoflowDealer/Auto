import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The Meta ads settings page (SCRUM-1171 S2). It promises only what the server does today: it checks
 * the token, keeps it sealed, lists ad accounts and reports the connection. Spending is not read yet.
 */
const settingsAdsMessages = defineBilingualMessages({
  SetAdsTitle: ["Facebook and Instagram ads", "إعلانات فيسبوك وإنستغرام"],
  SetAdsNote: ["We only read the ads and cannot change any of them", "بنقرأ الإعلانات بس، وما بنقدر نغيّر أي إعلان"],
  SetAdsFailed: ["We could not load the ad settings.", "ما قدرنا نجيب إعدادات الإعلانات."],
  SetAdsNeeded: ["Needed from you", "مطلوب منك"],

  SetAdsNotYours: ["This page is not one of yours", "هاي الصفحة مش من صلاحياتك"],
  SetAdsOwnerOnly: ["The owner connects the ads", "توصيل الإعلانات لصاحب المعرض"],
  SetAdsOwnerOnlyNote: ["If something needs changing, talk to the owner.", "إذا في شي لازم يتغيّر، احكي مع صاحب المعرض."],
  SetAdsNotAvailable: ["Connecting ads is not available for your dealership yet.", "توصيل الإعلانات مش متاح لمعرضك لسا."],

  SetAdsOffTitle: ["Your ads are not connected yet", "إعلاناتك مش موصولة لسا"],
  SetAdsOffNote: [
    "You take a read-only token from Facebook and paste it here. We only read the ads and cannot change any of them.",
    "بتاخد رمز قراءة من فيسبوك وبتحطه هون. بنقرأ الإعلانات بس، وما بنقدر نغيّر أي إعلان.",
  ],
  SetAdsConnect: ["Connect your ads", "وصّل الإعلانات"],

  // The order, and the need for an app, follow Meta's guide "Install Apps, Generate, Refresh, and Revoke Tokens".
  SetAdsConnectNote: ["Six steps in Facebook, then paste the token here", "ست خطوات بفيسبوك، وبعدها بتلصق الرمز هون"],
  SetAdsWhere: ["Where do you get the token?", "من وين بتجيب الرمز؟"],
  SetAdsSixSteps: ["Six steps in Facebook", "ست خطوات بفيسبوك"],
  SetAdsStep1: ["Open Business settings in Facebook", "افتح إعدادات الأعمال بفيسبوك"],
  SetAdsStep1Note: ["In the business account that holds the dealership's ads.", "من حساب الأعمال اللي عليه إعلانات المعرض."],
  SetAdsStep2: ['Go to "System users" and add one', 'ادخل على "مستخدمو النظام" وضيف واحد جديد'],
  SetAdsStep2Note: [
    'Name it AutoFlow so you recognise it later. If you are asked for a role, "Employee" is enough.',
    'سمّيه أوتوفلو عشان تعرفه بعدين. إذا سألك عن الدور، "موظف" بيكفي.',
  ],
  SetAdsStep3: ["Give it the ad accounts, for viewing only", "أعطيه حسابات الإعلانات، للمشاهدة بس"],
  SetAdsStep3Note: ['Choose "View performance" and nothing else.', 'اختار "عرض الأداء" وما تختار غيره.'],
  SetAdsStep4: ["Give it an app from the same business account", "أعطيه تطبيق من نفس حساب الأعمال"],
  SetAdsStep4Note: [
    "Facebook makes a token only for an app. If the business account has no app, create one first.",
    "فيسبوك بيعمل الرمز لتطبيق بس. إذا حساب الأعمال ما عليه تطبيق، اعمل واحد بالأول.",
  ],
  SetAdsStep5: ["Ask for a new token", "اطلب رمز جديد"],
  SetAdsStep5Note: [
    "Choose the same app, that the token never expires, and one permission only: {permission}. It means reading ads. If Facebook offers 60 days only, take it, and replace the token here before it runs out.",
    "اختار نفس التطبيق، وإنه الرمز ما ينتهي، وصلاحية وحدة بس: {permission}. معناها قراءة الإعلانات. إذا فيسبوك ما أعطاك إلا 60 يوم، خده وغيّر الرمز هون قبل ما يخلص.",
  ],
  SetAdsStep6: ["Copy the token and come back here", "انسخ الرمز وارجع لهون"],
  SetAdsStep6Note: [
    "The token is one long line of letters and numbers. Facebook shows it once.",
    "الرمز سطر طويل من حروف وأرقام. فيسبوك بيعرضه مرة وحدة.",
  ],
  SetAdsPaste: ["Paste the token here", "الصق الرمز هون"],
  SetAdsPasteHint: ["We store it locked and never show it to anyone again.", "بنحفظه مقفول، وما بنعرضه مرة ثانية لحدا."],
  SetAdsCheckNote: ["We check it with Facebook before saving.", "بنتأكد منه مع فيسبوك قبل ما نحفظه."],
  SetAdsCheck: ["Check and connect", "تأكد ووصّل"],
  SetAdsChecking: ["Checking…", "عم نتأكد…"],

  // Our words for each refusal of convex/ads/metaConnectionErrors.ts (see adsWords.ts).
  SetAdsNoToken: ["Paste the token first.", "الصق الرمز بالأول."],
  SetAdsNoServer: [
    "We could not reach AutoFlow, so nothing was sent. Check your internet, then paste the token again in a moment.",
    "ما قدرنا نوصل لأوتوفلو، فما انبعت شي. تأكد من الإنترنت، وبعدها الصق الرمز كمان مرة بعد شوي.",
  ],
  SetAdsTokenShape: [
    "This does not look like a Facebook token. Copy the whole line and paste it again.",
    "هاد مش شكل رمز فيسبوك. انسخ السطر كامل والصقه من جديد.",
  ],
  SetAdsTokenRefused: [
    "Facebook did not accept this token. Check that you copied all of it, or make a new one.",
    "فيسبوك ما قبل هالرمز. تأكد إنك نسخته كامل، أو اعمل رمز جديد.",
  ],
  SetAdsTokenCanChange: [
    "This token can do more than read ads, so we did not accept it. Make a new one that can only read.",
    "هالرمز بيقدر يعمل أكثر من قراءة الإعلانات، فما قبلناه. اعمل رمز جديد وعليه صلاحية القراءة بس.",
  ],
  SetAdsTokenCannotRead: [
    "This token cannot read ads. Make a new one with the ads_read permission.",
    "هالرمز ما بيقدر يقرأ الإعلانات. اعمل رمز جديد وعليه صلاحية ads_read.",
  ],
  SetAdsOffline: [
    "We could not finish the check with Facebook. Nothing was saved. Paste the token again in a little while.",
    "ما قدرنا نكمّل الفحص مع فيسبوك هلأ. ما انحفظ شي، الصق الرمز كمان مرة بعد شوي.",
  ],
  SetAdsStale: [
    "The connection changed while we were checking, so this token was not saved. Go back and look at it, then paste the token again if you still need to.",
    "التوصيل تغيّر وإحنا عم نتأكد، فما انحفظ هالرمز. ارجع شوفه، وبعدها الصق الرمز كمان مرة إذا لسا لازم.",
  ],
  SetAdsNotReady: [
    "Connecting ads is not switched on at our end yet. Nothing was saved.",
    "توصيل الإعلانات مش مفعّل من عندنا لسا. ما انحفظ شي.",
  ],
  SetAdsUnknown: [
    "Something went wrong, and we do not know whether it was saved. Go back and look at the connection, then try again.",
    "صار في مشكلة، وما بنعرف إذا انحفظ. ارجع شوف التوصيل، وبعدها جرّب كمان مرة.",
  ],

  SetAdsPick: ["Pick accounts", "اختار الحسابات"],
  SetAdsPickNote: [
    "The token works. Now pick the accounts you use to advertise the dealership",
    "الرمز شغّال. باقي تختار الحسابات اللي بتعلن عليها للمعرض",
  ],
  SetAdsWhich: ["Which ad accounts are the dealership's?", "أي حسابات إعلانات للمعرض؟"],
  SetAdsPickOne: [
    "Pick at least one account. If you want none, disconnect the ads.",
    "اختار حساب واحد على الأقل. إذا ما بدك أي حساب، افصل الإعلانات.",
  ],
  SetAdsPickMoved: [
    "The accounts changed while you were picking, so nothing was saved. Look at them again, then save.",
    "الحسابات تغيّرت وإنت عم تختار، فما انحفظ شي. شوفها كمان مرة وبعدها احفظ.",
  ],
  SetAdsPickLimit: [
    "We cannot keep more ad accounts for this dealership. Nothing was saved.",
    "ما بنقدر نضيف حسابات إعلانات أكثر لهالمعرض. ما انحفظ شي.",
  ],
  SetAdsPickGone: [
    "The token can no longer see these accounts, and saving takes them off the list:",
    "الرمز ما عاد يشوف هالحسابات، والحفظ بيشيلها من القائمة:",
  ],
  SetAdsPickKeeps: ["An account you remove keeps its old figures.", "الحساب اللي بتشيله بتضل أرقامه القديمة."],
  SetAdsPickSave: ["Save accounts", "احفظ الحسابات"],
  SetAdsPickSaved: ["The accounts were saved.", "انحفظت الحسابات."],
  SetAdsNoneSeen: ["This token sees no ad accounts", "هالرمز ما بيشوف أي حساب إعلانات"],
  SetAdsNoneSeenNote: [
    "Give the system user the ad accounts in Facebook. We look again every day, or you can connect again now.",
    "أعطي مستخدم النظام حسابات الإعلانات بفيسبوك. بنرجع نشوف كل يوم، أو وصّلها من جديد هلأ.",
  ],

  SetAdsPickFirst: ["Pick the accounts to read", "اختار الحسابات اللي بدك نقرأها"],
  SetAdsPickFirstNote: [
    "The connection works, but no ad account is picked, so we read nothing.",
    "التوصيل شغّال، بس ما في حساب إعلانات مختار، فما بنقرأ شي.",
  ],
  SetAdsAccounts: ["Ad accounts", "حسابات الإعلانات"],
  SetAdsChange: ["Change accounts", "غيّر الحسابات"],
  SetAdsChangeLater: ["You can change the accounts once the connection is back.", "بتقدر تغيّر الحسابات بعد ما يرجع التوصيل."],
  SetAdsInDinars: ["In dinars", "بالدينار"],
  SetAdsInDollars: ["In US dollars", "بالدولار"],
  SetAdsInOther: ["Currency: {currency}", "العملة: {currency}"],
  SetAdsNumber: ["account {id}", "حساب رقم {id}"],
  SetAdsNotRead: ["Its spending has not been read yet", "لسا ما قرأنا مصروفه"],
  SetAdsRead: ["Spending read {day}", "قرأنا مصروفه {day}"],
  SetAdsUnseen: ["The token can no longer see it", "الرمز ما عاد يشوفه"],
  SetAdsUnseenNote: [
    "Give it back to the system user in Facebook. We look again every day.",
    "رجّعه لمستخدم النظام بفيسبوك. بنرجع نشوف كل يوم.",
  ],
  SetAdsAccountFailed: ["We could not read it", "ما قدرنا نقرأه"],
  SetAdsStopped: ["Stopped", "وقف"],
  SetAdsUnchecked: ["We could not check", "ما قدرنا نتأكد"],

  SetAdsConnection: ["The connection", "التوصيل"],
  SetAdsToken: ["Read-only token", "رمز القراءة"],
  SetAdsWorks: ["Working, checked {day}", "شغّال، تأكدنا منه {day}"],
  SetAdsDead: ["No longer works", "ما عاد شغّال"],
  SetAdsTokenUnchecked: ["We could not check it", "ما قدرنا نتأكد منه"],
  SetAdsReplace: ["Replace token", "غيّر الرمز"],
  SetAdsAgain: ["Connect again", "وصّلها من جديد"],
  SetAdsToday: ["today", "اليوم"],
  SetAdsOnDay: ["on {date}", "يوم {date}"],
  SetAdsUnknownDay: ["at an unknown time", "بوقت مش معروف"],

  SetAdsLost: ["The connection dropped. We found out {day}", "انقطع التوصيل، وعرفنا {day}"],
  SetAdsLostNote: [
    "The token no longer works in Facebook. Make a new one and paste it here. What is saved stays as it is.",
    "الرمز ما عاد شغّال بفيسبوك. اعمل رمز جديد وحطه هون. المحفوظ بيضل مثل ما هو.",
  ],
  SetAdsCheckFailed: ["We could not check the token {day}", "ما قدرنا نتأكد من الرمز {day}"],
  SetAdsCheckFailedNote: [
    "The problem may be on Facebook's side. We try again every day, or connect again now.",
    "ممكن المشكلة من فيسبوك. بنجرّب لحالنا كل يوم، أو وصّلها من جديد هلأ.",
  ],
  SetAdsOurs: ["The problem is on our side", "المشكلة من عندنا"],
  SetAdsOursNote: [
    "Nothing is needed from you, and Facebook is not the cause. We try again every day.",
    "مش مطلوب منك شي، والسبب مش من فيسبوك. بنجرّب لحالنا كل يوم.",
  ],

  SetAdsUnopenedNote: [
    "We can no longer open the saved token. The cause is on our side, and pasting a token again fixes it.",
    "ما عاد نقدر نفتح الرمز المحفوظ. السبب من عندنا، وبتنحل لما تلصق رمز من جديد.",
  ],

  SetAdsDisconnect: ["Disconnect", "افصل الإعلانات"],
  SetAdsDisconnectAsk: ["Disconnect the ads?", "تفصل الإعلانات؟"],
  SetAdsDisconnectOk: ["Disconnect", "افصلها"],
  SetAdsStops: ["Stops", "بيوقف"],
  SetAdsStopsWhat: ["Reading your ads from Facebook", "قراءة إعلاناتك من فيسبوك"],
  SetAdsStays: ["Stays", "بيضل"],
  SetAdsStaysWhat: ["Everything already saved, and all leads", "كل المحفوظ من قبل، وكل المهتمين"],
  SetAdsRemoved: ["Is removed", "بينمسح"],
  SetAdsDisconnectNote: [
    "The ads themselves keep running in Facebook. To connect again you need to paste a token again.",
    "الإعلانات نفسها بتضل شغّالة بفيسبوك. عشان ترجع توصّلها لازم تلصق رمز من جديد.",
  ],
  SetAdsDisconnected: ["The ads were disconnected. What was saved is kept.", "انفصلت الإعلانات. المحفوظ بيضل مثل ما هو."],
  SetAdsDisconnectUnknown: [
    "Something went wrong, and we do not know whether the ads were disconnected. Close this, look at the connection, then try again.",
    "صار في مشكلة، وما بنعرف إذا انفصلت الإعلانات. سكّر هالشباك وشوف التوصيل، وبعدها جرّب كمان مرة.",
  ],
});

export const settingsAdsEn = settingsAdsMessages.en;
export const settingsAdsAr = settingsAdsMessages.ar;
