import { defineBilingualMessages } from "../defineBilingualMessages";

/**
 * The notifications page (SCRUM-1207). What each notification says is in `notifications.ts`, which
 * emails and WhatsApp share. A `_one`/`_two`/`_few`/`_other` family is read through `counted`.
 */
const alertsMessages = defineBilingualMessages({
  TellTitle: ["Notifications", "الإشعارات"],
  TellLoading: ["Loading the notifications", "عم نجيب الإشعارات"],
  TellFailed: ["The notifications could not be loaded.", "ما قدرنا نجيب الإشعارات."],
  TellNeeds_one: ["1 needs you", "إشعار واحد ناطرك"],
  TellNeeds_two: ["2 need you", "إشعارين ناطرينك"],
  TellNeeds_few: ["{n} need you", "{n} إشعارات ناطرتك"],
  TellNeeds_other: ["{n} need you", "{n} إشعار ناطرك"],
  /** While older ones are not loaded. `{waiting}` is one of the lines above. */
  TellAtLeast: ["At least {waiting}", "على الأقل {waiting}"],
  TellCannotOpen: [
    "Still waiting, on a page you do not have permission to open.",
    "لسا ناطر، بس بصفحة ما عندك صلاحية تفتحها.",
  ],
  TellInform:["Just so you know", "للعلم بس"],
  TellCalm: ["No notification is waiting for you.", "ما في إشعار ناطرك."],
  TellSettled: ["No longer waiting for you", "ما عاد ناطرك"],
  TellNew: ["New", "جديد"],
  TellNone: ["Nothing yet", "ما في إشعارات لسا"],
  TellNoneNote: ["When something concerns you, it shows here.", "لما يصير شي بيخصك، بيبيّن هون."],
  TellNoneAbout: ["Nothing about this.", "ما في شي عن هالموضوع."],
  TellAbout: ["About what?", "عن شو؟"],
  TellEverything: ["Everything", "كل شي"],
  TellMore: ["Show more", "بيّن كمان"],
  TellRowMore: ["More for: {title}", "خيارات: {title}"],
  TellMarkRead: ["Mark as read", "علّمه مقروء"],
  TellClear: ["Clear it away", "شيله من القائمة"],
  TellMarkAll: ["Mark all as read", "علّمها كلها مقروءة"],
  TellSaidAllRead: ["All marked as read.", "صارت كلها مقروءة."],
  TellClearRead: ["Clear away what I read", "شيل اللي قرأته"],
  TellSaidCleared: ["Cleared. You will find them with the older ones.", "انشالت. بتلاقيها مع القديمة."],
  TellSaidReading: ["Marking them all as read. There are many, so it takes a little.", "عم نعلّمها كلها مقروءة. عددها كبير، بدها شوي."],
  TellSaidClearing: ["Clearing them away. There are many, so it takes a little.", "عم نشيلها. عددها كبير، بدها شوي."],
  TellClearTitle:["Clear away what you read?", "نشيل اللي قرأته؟"],
  TellClearSome_one: ["1 of them still needs you. It stays with the older ones.", "واحد منها لسا ناطرك. بتلاقيه مع القديمة."],
  TellClearSome_two: ["2 of them still need you. They stay with the older ones.", "اثنين منها لسا ناطرينك. بتلاقيهم مع القديمة."],
  TellClearSome_few: ["{n} of them still need you. They stay with the older ones.", "{n} منها لسا ناطرينك. بتلاقيهم مع القديمة."],
  TellClearSome_other: ["{n} of them still need you. They stay with the older ones.", "{n} منها لسا ناطرينك. بتلاقيهم مع القديمة."],
  TellClearUnseen: [
    "Not all of them are shown here. Some of the others may still need you.",
    "مش كلها مبيّنة هون. ممكن في منها شي لسا ناطرك.",
  ],
  TellClearOk: ["Clear them away", "شيلهم"],

  // The older ones
  TellSeeOld: ["See older ones", "شوف القديمة"],
  TellOldTitle: ["Older notifications", "الإشعارات القديمة"],
  TellOldNote: ["The ones you cleared away", "اللي شلتها من القائمة"],
  TellOldNone: ["You have not cleared any away.", "ما شلت ولا إشعار لسا."],

  // How they arrive
  TellReach: ["How should we reach you?", "وين بدك توصلك؟"],
  TellReachNote: [
    "You always get them here. Choose what else should reach you by email, WhatsApp or browser. The phone app has its own alerts.",
    "هون بالنظام بتوصلك دايماً. اختار شو كمان يوصلك بالإيميل أو الواتساب أو المتصفح. تطبيق الموبايل إله تنبيهاته لحاله.",
  ],
  TellReachFailed: ["Your choices could not be loaded.", "ما قدرنا نجيب اختياراتك."],
  TellDevice: ["On this device", "عهالجهاز"],
  TellDeviceNote: ["Even when AutoFlow is closed.", "حتى لو AutoFlow مسكّر."],
  TellCheckFailed: ["We could not check whether alerts are on here", "ما قدرنا نتأكد إذا الإشعارات شغّالة هون"],
  TellBlocked:["Your browser blocks notifications", "المتصفح مسكّر الإشعارات"],
  TellBlockedNote: [
    "Allow them for this site in the browser's settings, then come back here.",
    "اسمح فيها لهالموقع من إعدادات المتصفح، وارجع لهون.",
  ],
  TellCannot: ["This device cannot receive notifications", "هالجهاز ما بيستقبل إشعارات"],
  TellIphone: [
    "On an iPhone, add AutoFlow to the home screen first, and open it from there.",
    "على الآيفون، ضيف AutoFlow للشاشة الرئيسية أول، وافتحه من هناك.",
  ],
  TellNotSetUp: ["Device notifications are not set up yet", "إشعارات الأجهزة مش مجهّزة لسا"],
  TellDevices: ["Your devices", "أجهزتك"],
  TellDeviceNoName: ["A device", "جهاز"],
  TellOn: ["On", "شغّال"],
  TellOff: ["Off", "مطفي"],
  TellPhone: ["WhatsApp number", "رقم الواتساب"],
  TellPhoneNone: ["No number yet. Nothing reaches your WhatsApp without it.", "ما في رقم لسا. بدونه ما بيوصلك شي عالواتساب."],
  TellPhoneChange: ["Change the number", "غيّر الرقم"],
  TellPhoneAdd: ["Add the number", "ضيف الرقم"],
  TellPhoneTitle: ["WhatsApp number for alerts", "رقم الواتساب للإشعارات"],
  TellPhoneNote: ["With the country code, like +962 7 9000 0099.", "مع رمز البلد، مثل \u2066+962 7 9000 0099\u2069."],
  TellSaidPhone: ["The number was saved.", "انحفظ الرقم."],
  TellSave: ["Save", "احفظ"],
  TellWhich: ["What should reach you, and where", "شو يوصلك، ووين"],
  TellEmail: ["Email", "الإيميل"],
  TellWhatsapp: ["WhatsApp", "الواتساب"],
  TellPush: ["Browser alerts", "تنبيهات المتصفح"],
  TellOnlyHere: ["No email, WhatsApp or browser alerts", "بدون إيميل ولا واتساب ولا تنبيهات متصفح"],

  // What they are about
  TellAboutSales: ["Customers and sales", "العملاء والبيع"],
  TellAboutInventory: ["Cars", "السيارات"],
  TellAboutFinance: ["Money", "الفلوس"],
  TellAboutOperations: ["Tasks and workshop", "المهام والورشة"],
  TellAboutTeam: ["Team", "الفريق"],
  TellAboutSocial: ["Social media", "السوشال"],
  TellAboutSystem: ["AutoFlow", "AutoFlow"],
});

export const alertsEn = alertsMessages.en;
export const alertsAr = alertsMessages.ar;
